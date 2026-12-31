/**
 * Writing into what belongs to somebody else: every application write that the
 * grants allow, tried by the wrong person. RLS either refuses the statement or
 * lets it touch no row.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/lib/db/client";
import { withUserContext } from "../../src/lib/db/context";
import { pgResult, resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const { db, pool: appPool } = createDb(urls.app);
const owner = new Pool({ connectionString: urls.migrator });

const id = {
  owner: randomUUID(),
  anna: randomUUID(), // reserves and organizes
  ben: randomUUID(), // member of the gift
  cleo: randomUUID(), // guest outside the gift
  otto: randomUUID(), // not on the list
  list: randomUUID(),
  ottoList: randomUUID(),
  item: randomUUID(),
  spare: randomUUID(),
  link: randomUUID(),
};
let reservation: string;
let loneReservation: string;
let pool: string;

const as = async (user: string, text: string) =>
  pgResult(await withUserContext(db, user, (tx) => tx.execute(sql.raw(text)))).rows;
/** Refused by a policy: the database says so. */
const refused = async (user: string, text: string) =>
  expect(as(user, text), text).rejects.toMatchObject({ cause: { message: expect.stringMatching(/row-level security/) } });
/** Hidden by a policy: the statement runs and finds no row. */
const untouched = async (user: string, text: string) => expect(await as(user, `${text} returning 1`), text).toEqual([]);
const admin = async (text: string) => (await owner.query(text)).rows;

beforeAll(async () => {
  await resetTestDb(urls.migrator);
  for (const [name, uid] of Object.entries(id).slice(0, 5))
    await owner.query("insert into users (id, email, email_verified, display_name) values ($1,$2,true,$3)", [
      uid,
      `${name}@example.test`,
      name,
    ]);
  await admin(`insert into lists (id, owner_id, title) values ('${id.list}','${id.owner}','Birthday'),
               ('${id.ottoList}','${id.otto}','Elsewhere')`);
  await admin(`insert into list_items (id, list_id, name) values ('${id.item}','${id.list}','Bike'),
               ('${id.spare}','${id.list}','Book')`);
  for (const guest of [id.anna, id.ben, id.cleo])
    await admin(`insert into list_shares (list_id, token, user_id, status, accepted_at)
                 values ('${id.list}','${randomUUID()}','${guest}','accepted',now())`);
  await admin(`insert into list_shares (id, list_id, token) values ('${id.link}','${id.list}','${randomUUID()}')`);

  [{ id: reservation }] = (await as(
    id.anna,
    `insert into reservations (item_id, reserved_by) values ('${id.item}','${id.anna}') returning id`,
  )) as { id: string }[];
  [{ id: pool }] = (await as(
    id.anna,
    `insert into gift_pools (reservation_id, organizer_id) values ('${reservation}','${id.anna}') returning id`,
  )) as { id: string }[];
  for (const member of [id.anna, id.ben])
    await as(member, `insert into gift_contributions (pool_id, contributor_id) values ('${pool}','${member}')`);
  // a reservation whose gift does not exist yet
  [{ id: loneReservation }] = (await as(
    id.anna,
    `insert into reservations (item_id, reserved_by) values ('${id.spare}','${id.anna}') returning id`,
  )) as { id: string }[];
}, 120_000);

afterAll(async () => {
  await appPool.end();
  await owner.end();
});

describe("writing into somebody else's things", () => {
  it("lists: only in one's own name, only by the owner", async () => {
    for (const who of [id.anna, id.otto]) {
      await refused(who, `insert into lists (owner_id, title) values ('${id.owner}','Planted')`);
      await untouched(who, `update lists set title = 'Taken' where id = '${id.list}'`);
      await untouched(who, `delete from lists where id = '${id.list}'`);
    }
    await refused(id.owner, `update lists set owner_id = '${id.anna}' where id = '${id.list}'`);
  });

  it("wishes: only by the owner, and never moved to a list of somebody else", async () => {
    for (const who of [id.anna, id.otto]) {
      await refused(who, `insert into list_items (list_id, name) values ('${id.list}','Planted')`);
      await untouched(who, `update list_items set name = 'Taken' where id = '${id.item}'`);
      await untouched(who, `delete from list_items where id = '${id.spare}'`);
    }
    await refused(id.owner, `update list_items set list_id = '${id.ottoList}' where id = '${id.spare}'`);
  });

  it("share links: only by the owner of the list", async () => {
    for (const who of [id.anna, id.otto]) {
      await refused(who, `insert into list_shares (list_id, token) values ('${id.list}','${randomUUID()}')`);
      await untouched(who, `update list_shares set status = 'revoked' where id = '${id.link}'`);
    }
    await refused(id.owner, `update list_shares set list_id = '${id.ottoList}' where id = '${id.link}'`);
  });

  // the row of a removed member is what keeps them out: not even the owner may delete it
  it("share rows are never deleted by the application, only revoked", async () => {
    for (const who of [id.owner, id.anna, id.otto])
      await expect(as(who, `delete from list_shares where list_id = '${id.list}'`), who).rejects.toMatchObject({
        cause: { message: expect.stringMatching(/permission denied/) },
      });
  });

  it("a gift is started only by whoever reserved, in their own name", async () => {
    const start = (organizer: string) =>
      `insert into gift_pools (reservation_id, organizer_id) values ('${loneReservation}','${organizer}')`;
    await refused(id.cleo, start(id.cleo));
    await refused(id.otto, start(id.otto));
    await refused(id.anna, start(id.ben));
  });

  it("nobody is put into a gift by somebody else, and nobody joins from outside the list", async () => {
    const join = (who: string) =>
      `insert into gift_contributions (pool_id, contributor_id) values ('${pool}','${who}')`;
    await refused(id.anna, join(id.cleo));
    await refused(id.otto, join(id.otto));
    await refused(id.otto, `insert into join_requests (pool_id, user_id) values ('${pool}','${id.otto}')`);
    await refused(id.ben, `insert into join_requests (pool_id, user_id) values ('${pool}','${id.cleo}')`);
  });

  it("only the organizer changes the gift or answers a request", async () => {
    await as(id.cleo, `insert into join_requests (pool_id, user_id) values ('${pool}','${id.cleo}')`);
    for (const who of [id.ben, id.cleo, id.owner, id.otto]) {
      await untouched(who, `update gift_pools set join_mode = 'approval_required' where id = '${pool}'`);
      await untouched(who, `update gift_pools set organizer_id = '${who}' where id = '${pool}'`);
      await untouched(who, `update join_requests set status = 'approved' where pool_id = '${pool}'`);
    }
    expect(await admin("select join_mode, organizer_id from gift_pools")).toEqual([
      { join_mode: "open", organizer_id: id.anna },
    ]);
    expect(await admin("select status from join_requests")).toEqual([{ status: "pending" }]);
  });

  it("nobody changes somebody else's language or name card, and only English and Slovak exist", async () => {
    await untouched(
      id.anna,
      `update users set locale = 'sk', locale_chosen = true, name_card_closed = true where id = '${id.ben}'`,
    );
    await expect(as(id.anna, `update users set locale = 'de' where id = '${id.anna}'`)).rejects.toMatchObject({
      cause: { code: "23514" },
    });
  });
});
