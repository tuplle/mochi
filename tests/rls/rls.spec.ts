/**
 * Integration tests for Row-Level Security against a real PostgreSQL.
 *
 * Requires `pnpm db:up` and the DATABASE_URL_TEST* variables from `.env`.
 * The `mochi_test` database is wiped and re-migrated on every run.
 *
 * Roles under test: owner, accepted guest, pool member, non-member (outsider),
 * anonymous. The central invariant: the list owner never sees reservations,
 * pools, contributions or guest-only activity, and no side channel leaks them.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/lib/db/client";
import { withUserContext } from "../../src/lib/db/context";
import { resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();

const owner = new Pool({ connectionString: urls.migrator }); // schema owner: bypasses RLS, used for seeding/inspection
const authPool = new Pool({ connectionString: urls.auth }); // Better Auth role
const { db, pool: appPool } = createDb(urls.app); // application role (mochi_app)

const id = {
  owner: randomUUID(),
  g1: randomUUID(), // reserver / organizer
  g2: randomUUID(), // guest, joins the pool
  g3: randomUUID(), // guest without can_reserve
  g4: randomUUID(), // late joiner (joins the pool, then leaves the list)
  x: randomUUID(), // outsider
  newbie: randomUUID(), // joins through a link
  invitee: randomUUID(), // joins through a targeted e-mail invitation
  list: randomUUID(),
  itemReserved: randomUUID(),
  itemFree: randomUUID(),
  itemCleared: randomUUID(),
  link: randomUUID(),
};
const LINK_TOKEN = "link-" + randomUUID().replace(/-/g, "");

type Row = Record<string, unknown>;
const q = async (userId: string | null, text: string): Promise<Row[]> =>
  withUserContext(db, userId, async (tx) => {
    const res = await tx.execute(sql.raw(text));
    return res.rows as Row[];
  });
const count = async (userId: string | null, table: string, where = "true") =>
  Number((await q(userId, `select count(*)::int as n from ${table} where ${where}`))[0].n);

/** Message of the underlying PostgreSQL error (Drizzle wraps it in `cause`). */
const failure = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e: any) {
    return String(e?.cause?.message ?? e?.message ?? e);
  }
  return "NO ERROR";
};
const asAdmin = async (text: string, params: unknown[] = []) => (await owner.query(text, params)).rows;

let reservationId: string;
let poolId: string;

beforeAll(async () => {
  await resetTestDb(urls.migrator);

  for (const [key, name] of [
    ["owner", "Olga Owner"],
    ["g1", "Gita Guest"],
    ["g2", "Gabo Guest"],
    ["g3", "Gero ViewOnly"],
    ["g4", "Gus Late"],
    ["x", "Xena Outsider"],
    ["newbie", "Nina Newbie"],
    ["invitee", "Ivo Invitee"],
  ] as const) {
    await asAdmin("INSERT INTO users (id, email, email_verified, display_name) VALUES ($1,$2,true,$3)", [
      id[key],
      `${key}@example.test`,
      name,
    ]);
  }
  await asAdmin("INSERT INTO lists (id, owner_id, title) VALUES ($1,$2,'Birthday')", [id.list, id.owner]);
  await asAdmin(
    `INSERT INTO list_items (id, list_id, name, is_cleared, cleared_at, created_at) VALUES
       ($1,$4,'Reserved thing',false,null, now() - interval '3 day'),
       ($2,$4,'Free thing',false,null, now() - interval '2 day'),
       ($3,$4,'Old thing',true, now(), now() - interval '1 day')`,
    [id.itemReserved, id.itemFree, id.itemCleared, id.list],
  );
  for (const [uid, canReserve] of [
    [id.g1, true],
    [id.g2, true],
    [id.g3, false],
    [id.g4, true],
  ] as const) {
    await asAdmin(
      "INSERT INTO list_shares (list_id, token, user_id, status, can_reserve, accepted_at) VALUES ($1,$2,$3,'accepted',$4,now())",
      [id.list, "m-" + randomUUID(), uid, canReserve],
    );
  }
  await asAdmin("INSERT INTO list_shares (id, list_id, token, status) VALUES ($1,$2,$3,'pending')", [
    id.link,
    id.list,
    LINK_TOKEN,
  ]);

  // G1 reserves an item, becomes organizer with 60 %.
  reservationId = (
    await q(id.g1, `insert into reservations (item_id, reserved_by) values ('${id.itemReserved}','${id.g1}') returning id`)
  )[0].id as string;
  poolId = (
    await q(
      id.g1,
      `insert into gift_pools (reservation_id, organizer_id) values ('${reservationId}','${id.g1}') returning id`,
    )
  )[0].id as string;
  await q(id.g1, `insert into gift_contributions (pool_id, contributor_id) values ('${poolId}','${id.g1}')`);
  // the reservation and the wishes above logged their own events; this one happens inside the pool
  await asAdmin(
    `insert into activity_events (list_id, actor_id, item_id, event_type, visibility_scope, metadata) values
       ($1,$2,$3,'pool_joined','guest_only', jsonb_build_object('poolId', $4::uuid))`,
    [id.list, id.g1, id.itemReserved, poolId],
  );
}, 120_000);

afterAll(async () => {
  await appPool.end();
  await authPool.end();
  await owner.end();
});

describe("owner blindness (central invariant)", () => {
  it("the owner reads zero reservation / pool / contribution / join-request rows", async () => {
    for (const t of ["reservations", "gift_pools", "gift_contributions", "join_requests"]) {
      expect(await count(id.owner, t), t).toBe(0);
    }
  });

  it("the owner sees only owner_safe activity", async () => {
    const rows = await q(id.owner, "select event_type, visibility_scope from activity_events");
    expect(new Set(rows.map((r) => r.visibility_scope))).toEqual(new Set(["owner_safe"]));
    expect(await count(id.owner, "activity_events", "event_type in ('item_reserved', 'pool_joined')")).toBe(0);
  });

  it("the owner cannot reserve, join a pool, or forge guest-only activity", async () => {
    expect(
      await failure(q(id.owner, `insert into reservations (item_id, reserved_by) values ('${id.itemFree}','${id.owner}')`)),
    ).toMatch(/row-level security/);
    expect(
      await failure(
        q(id.owner, `insert into gift_contributions (pool_id, contributor_id, share_percentage) values ('${poolId}','${id.owner}',10)`),
      ),
    ).toMatch(/row-level security/);
    expect(
      await failure(
        q(id.owner, `insert into activity_events (list_id, actor_id, event_type, visibility_scope) values ('${id.list}','${id.owner}','x','guest_only')`),
      ),
    ).toMatch(/permission denied/);
  });

  it("the owner cannot make themselves a guest (policy and trigger)", async () => {
    expect(
      await failure(
        q(id.owner, `insert into list_shares (list_id, token, user_id, status) values ('${id.list}','t-${randomUUID()}','${id.owner}','accepted')`),
      ),
    ).toMatch(/row-level security|cannot be a guest/); // the BEFORE trigger fires ahead of the policy check
    // Updating a pending link to point at the owner passes the policy but must hit the trigger.
    expect(
      await failure(q(id.owner, `update list_shares set user_id = '${id.owner}', status = 'accepted' where id = '${id.link}'`)),
    ).toMatch(/cannot be a guest/);
    expect(await count(id.owner, "reservations")).toBe(0);
  });

  it("reservation activity does not change what the owner sees (ordering / timestamps / counts)", async () => {
    const before = await q(id.owner, "select id, updated_at from list_items order by created_at, id");
    const listBefore = await q(id.owner, "select updated_at from lists");
    // another guest reserves the free item, then cancels it
    const res = await q(
      id.g2,
      `insert into reservations (item_id, reserved_by) values ('${id.itemFree}','${id.g2}') returning id`,
    );
    await asAdmin("update reservations set status = 'cancelled', cancelled_at = now() where id = $1", [res[0].id]);
    const after = await q(id.owner, "select id, updated_at from list_items order by created_at, id");
    expect(after).toEqual(before);
    expect(await q(id.owner, "select updated_at from lists")).toEqual(listBefore);
    expect(await count(id.owner, "list_items")).toBe(3);
  });

  it("the owner cannot read other users' private profile data", async () => {
    expect(await count(id.owner, "users")).toBe(1); // only their own row
  });
});

describe("accepted guests", () => {
  it("every accepted guest sees the reservation, its pool and the join mode", async () => {
    for (const g of [id.g1, id.g2, id.g3]) {
      expect(await count(g, "reservations", "status = 'active'"), "reservations").toBe(1);
      const pools = await q(g, "select join_mode from gift_pools");
      expect(pools).toEqual([{ join_mode: "open" }]);
    }
  });

  it("a reservation is news for every guest, what happens inside a gift only for its members", async () => {
    const reserved = await count(id.g1, "activity_events", "event_type = 'item_reserved'");
    expect(reserved).toBeGreaterThan(0);
    expect(await count(id.g2, "activity_events", "event_type = 'item_reserved'")).toBe(reserved);
    expect(await count(id.g1, "activity_events", "event_type = 'pool_joined'")).toBe(1);
    expect(await count(id.g2, "activity_events", "event_type = 'pool_joined'")).toBe(0); // guest, but not in the pool
  });

  it("the app role has no rights it does not need", async () => {
    for (const text of [
      `insert into activity_events (list_id, actor_id, event_type, visibility_scope) values ('${id.list}','${id.g1}','item_received','owner_safe')`,
      `update reservations set status = 'cancelled' where id = '${reservationId}'`,
      `delete from reservations where id = '${reservationId}'`,
      `delete from gift_pools where id = '${poolId}'`,
      `update gift_pools set reservation_id = reservation_id where id = '${poolId}'`,
      `delete from gift_contributions where pool_id = '${poolId}'`,
      `update join_requests set user_id = user_id`,
    ]) {
      expect(await failure(q(id.g1, text)), text).toMatch(/permission denied/);
    }
  });

  it("contribution details are visible to pool members only", async () => {
    expect(await count(id.g1, "gift_contributions")).toBe(1); // organizer is a member
    expect(await count(id.g2, "gift_contributions")).toBe(0); // guest, not (yet) a member
  });

  it("a guest without can_reserve cannot reserve", async () => {
    expect(
      await failure(q(id.g3, `insert into reservations (item_id, reserved_by) values ('${id.itemFree}','${id.g3}')`)),
    ).toMatch(/row-level security/);
  });

  it("a cleared item cannot be reserved", async () => {
    expect(
      await failure(q(id.g2, `insert into reservations (item_id, reserved_by) values ('${id.itemCleared}','${id.g2}')`)),
    ).toMatch(/row-level security/);
  });

  it("only one active reservation per item", async () => {
    expect(
      await failure(q(id.g2, `insert into reservations (item_id, reserved_by) values ('${id.itemReserved}','${id.g2}')`)),
    ).toMatch(/uq_one_active_reservation_per_item/);
  });

  it("a user cannot reserve in the name of someone else", async () => {
    expect(
      await failure(q(id.g2, `insert into reservations (item_id, reserved_by) values ('${id.itemFree}','${id.g1}')`)),
    ).toMatch(/row-level security/);
  });
});

/** contributor -> share (number, or null while the organizer has not assigned one) as seen by `as`. */
const shares = async (as: string) =>
  Object.fromEntries(
    (await q(as, "select contributor_id, share_percentage::float as s from gift_contributions")).map((r) => [
      r.contributor_id,
      r.s,
    ]),
  );
const poolMode = async (as: string) => (await q(as, "select split_mode, join_mode, organizer_id from gift_pools"))[0];

describe("gift pool: split, joining, organizer, leaving", () => {
  it("a new pool is 100 % the organizer's; members cannot choose their own share", async () => {
    expect(await shares(id.g1)).toEqual({ [id.g1]: 100 });
    expect((await poolMode(id.g1)).split_mode).toBe("auto");
    expect(
      await failure(q(id.g2, `insert into gift_contributions (pool_id, contributor_id, share_percentage) values ('${poolId}','${id.g2}',30)`)),
    ).toMatch(/row-level security/);
  });

  it("joining an open pool splits equally", async () => {
    await q(id.g2, `insert into gift_contributions (pool_id, contributor_id) values ('${poolId}','${id.g2}')`);
    expect(await shares(id.g2)).toEqual({ [id.g1]: 50, [id.g2]: 50 });
    expect(await count(id.owner, "gift_contributions")).toBe(0);
  });

  it("an approval-required pool needs an approved request; three members: the organizer takes the remainder", async () => {
    await q(id.g1, `update gift_pools set join_mode = 'approval_required' where id = '${poolId}'`);
    expect(
      await failure(q(id.g3, `insert into gift_contributions (pool_id, contributor_id) values ('${poolId}','${id.g3}')`)),
    ).toMatch(/row-level security/);
    await q(id.g3, `insert into join_requests (pool_id, user_id) values ('${poolId}','${id.g3}')`);
    expect(await count(id.owner, "join_requests")).toBe(0);
    // the requester cannot approve their own request, nor create an approved one
    await q(id.g3, `update join_requests set status = 'approved' where user_id = '${id.g3}'`);
    expect((await q(id.g3, "select status from join_requests"))[0].status).toBe("pending");
    expect(
      await failure(q(id.g2, `insert into join_requests (pool_id, user_id, status) values ('${poolId}','${id.g2}','approved')`)),
    ).toMatch(/row-level security/);
    await q(id.g1, `update join_requests set status = 'approved', decided_at = now() where user_id = '${id.g3}'`);
    await q(id.g3, `insert into gift_contributions (pool_id, contributor_id) values ('${poolId}','${id.g3}')`);

    const s3 = await shares(id.g3);
    expect(s3).toEqual({ [id.g1]: 33.34, [id.g2]: 33.33, [id.g3]: 33.33 });
    expect(Object.values(s3).reduce((a, b) => (a ?? 0) + (b ?? 0), 0)).toBeCloseTo(100, 5);
  });

  it("members cannot change shares, and the organizer cannot re-assign a row to someone else", async () => {
    await q(id.g2, `update gift_contributions set share_percentage = 90 where contributor_id = '${id.g2}'`);
    expect(await shares(id.g2)).toEqual({ [id.g1]: 33.34, [id.g2]: 33.33, [id.g3]: 33.33 });
    expect((await poolMode(id.g2)).split_mode).toBe("auto");
    expect(
      await failure(q(id.g1, `update gift_contributions set contributor_id = '${id.g4}' where contributor_id = '${id.g3}'`)),
    ).toMatch(/permission denied/);
  });

  it("editing a share by hand switches the pool to manual; the others keep their values", async () => {
    await q(id.g1, `update gift_contributions set share_percentage = 20 where contributor_id = '${id.g3}'`);
    expect((await poolMode(id.g1)).split_mode).toBe("manual");
    expect(await shares(id.g1)).toEqual({ [id.g1]: 33.34, [id.g2]: 33.33, [id.g3]: 20 });
    await q(id.g1, `update gift_contributions set share_percentage = 30 where contributor_id = '${id.g2}'`);
    await q(id.g1, `update gift_contributions set share_percentage = 50 where contributor_id = '${id.g1}'`);
    expect(await shares(id.g1)).toEqual({ [id.g1]: 50, [id.g2]: 30, [id.g3]: 20 });
  });

  it("the total can never exceed 100 (checked at commit)", async () => {
    expect(
      await failure(q(id.g1, `update gift_contributions set share_percentage = 40 where contributor_id = '${id.g2}'`)),
    ).toMatch(/must not exceed 100/);
    expect(await shares(id.g1)).toEqual({ [id.g1]: 50, [id.g2]: 30, [id.g3]: 20 });
  });

  it("in manual mode a new member joins without a share and nobody else changes", async () => {
    await q(id.g1, `update gift_pools set join_mode = 'open' where id = '${poolId}'`);
    await q(id.g4, `insert into gift_contributions (pool_id, contributor_id) values ('${poolId}','${id.g4}')`);
    expect(await shares(id.g4)).toEqual({ [id.g1]: 50, [id.g2]: 30, [id.g3]: 20, [id.g4]: null });
    // the organizer makes room and assigns the new member's share
    await q(id.g1, `update gift_contributions set share_percentage = 10 where contributor_id = '${id.g3}'`);
    await q(id.g1, `update gift_contributions set share_percentage = 10 where contributor_id = '${id.g4}'`);
    expect(await shares(id.g1)).toEqual({ [id.g1]: 50, [id.g2]: 30, [id.g3]: 10, [id.g4]: 10 });
  });

  it("switching back to auto discards the manual shares", async () => {
    await q(id.g1, `update gift_pools set split_mode = 'auto' where id = '${poolId}'`);
    expect(await shares(id.g1)).toEqual({ [id.g1]: 25, [id.g2]: 25, [id.g3]: 25, [id.g4]: 25 });
  });

  it("leaving a list drops the pool membership and the auto split follows; the organizer cannot leave first", async () => {
    expect(await failure(q(id.g1, `select leave_list('${id.list}')`))).toMatch(/transfer the organizer role/);
    await q(id.g4, `select leave_list('${id.list}')`);
    expect(await shares(id.g1)).toEqual({ [id.g1]: 33.34, [id.g2]: 33.33, [id.g3]: 33.33 });
    expect(await count(id.g4, "lists")).toBe(0);
    expect(await count(id.g4, "list_shares")).toBe(0);
    expect(await count(id.owner, "activity_events", "event_type = 'guest_left'")).toBe(1);
    expect(await failure(q(id.g4, `select leave_list('${id.list}')`))).toMatch(/list not found/);
  });

  it("the organizer role moves only to a member, and the remainder moves with it", async () => {
    expect(await failure(q(id.g1, `update gift_pools set organizer_id = '${id.x}' where id = '${poolId}'`))).toMatch(
      /row-level security/,
    );
    await q(id.g1, `update gift_pools set organizer_id = '${id.g2}' where id = '${poolId}'`);
    expect(await shares(id.g2)).toEqual({ [id.g1]: 33.33, [id.g2]: 33.34, [id.g3]: 33.33 });
    expect((await poolMode(id.g2)).organizer_id).toBe(id.g2);
    // the former organizer can no longer change the pool
    await q(id.g1, `update gift_pools set join_mode = 'approval_required' where id = '${poolId}'`);
    expect((await poolMode(id.g1)).join_mode).toBe("open");
  });

  it("leaving a manual pool frees the share without touching the others", async () => {
    await q(id.g2, `update gift_contributions set share_percentage = 30 where contributor_id = '${id.g3}'`);
    await q(id.g2, `update gift_contributions set share_percentage = 30 where contributor_id = '${id.g1}'`);
    await q(id.g2, `update gift_contributions set share_percentage = 40 where contributor_id = '${id.g2}'`);
    await q(id.g3, `select leave_pool('${poolId}')`);
    expect(await shares(id.g1)).toEqual({ [id.g1]: 30, [id.g2]: 40 }); // total 70: the freed 30 is simply unassigned
    expect((await poolMode(id.g1)).split_mode).toBe("manual");
  });

  it("the organizer cannot leave while others remain; non-members cannot leave a pool", async () => {
    expect(await failure(q(id.g2, `select leave_pool('${poolId}')`))).toMatch(/transfer the organizer role first/);
    expect(await failure(q(id.x, `select leave_pool('${poolId}')`))).toMatch(/pool not found/);
    expect(await failure(q(id.g3, `select leave_pool('${poolId}')`))).toMatch(/pool not found/);
  });

  it("a sole organizer leaving dissolves the pool and frees the item", async () => {
    const res = await q(id.g2, `insert into reservations (item_id, reserved_by) values ('${id.itemFree}','${id.g2}') returning id`);
    const pool2 = (
      await q(id.g2, `insert into gift_pools (reservation_id, organizer_id) values ('${res[0].id}','${id.g2}') returning id`)
    )[0].id;
    await q(id.g2, `insert into gift_contributions (pool_id, contributor_id) values ('${pool2}','${id.g2}')`);
    expect((await shares(id.g2))[id.g2]).toBe(100);

    await q(id.g2, `select leave_pool('${pool2}')`);
    expect(await count(id.g2, "gift_pools", `id = '${pool2}'`)).toBe(0);
    expect((await q(id.g2, `select status from reservations where id = '${res[0].id}'`))[0].status).toBe("cancelled");
    // the item can be reserved again
    const again = await q(id.g1, `insert into reservations (item_id, reserved_by) values ('${id.itemFree}','${id.g1}') returning id`);
    await asAdmin("update reservations set status = 'cancelled', cancelled_at = now() where id = $1", [again[0].id]);
  });
});

describe("non-members and anonymous callers", () => {
  it("an outsider sees nothing", async () => {
    for (const t of ["lists", "list_items", "list_shares", "reservations", "gift_pools", "gift_contributions", "join_requests", "activity_events"]) {
      expect(await count(id.x, t), t).toBe(0);
    }
    expect(
      await failure(q(id.x, `insert into reservations (item_id, reserved_by) values ('${id.itemFree}','${id.x}')`)),
    ).toMatch(/row-level security/);
  });

  it("an anonymous caller (no user context) sees nothing", async () => {
    for (const t of ["users", "lists", "list_items", "list_shares", "reservations", "gift_pools", "gift_contributions", "activity_events"]) {
      expect(await count(null, t), t).toBe(0);
    }
  });

  it("the identity never leaks to the next request on a pooled connection", async () => {
    await q(id.g1, "select 1");
    const rows = await q(null, "select current_app_user_id() as uid");
    expect(rows[0].uid).toBeNull();
  });

  it("rejects a malformed user id before touching the database", async () => {
    await expect(withUserContext(db, "1; drop table users", async () => 1)).rejects.toThrow(/UUID/);
  });
});

describe("users and public profiles", () => {
  it("a user sees only their own full row", async () => {
    expect(await count(id.g1, "users")).toBe(1);
  });

  it("user_public_profiles exposes only id + display_name of connected users", async () => {
    const names = (await q(id.g1, "select display_name from user_public_profiles order by display_name")).map((r) => r.display_name);
    expect(names).toEqual(["Gabo Guest", "Gero ViewOnly", "Gita Guest", "Olga Owner"]); // owner, co-guests, self; no outsider
    const cols = Object.keys((await q(id.g1, "select * from user_public_profiles limit 1"))[0]);
    expect(cols.sort()).toEqual(["display_name", "id"]);
    expect(await count(id.x, "user_public_profiles")).toBe(1); // only themselves
    expect(await count(null, "user_public_profiles")).toBe(0);
  });

  it("the owner sees the display names of their guests, nothing more", async () => {
    expect(await count(id.owner, "user_public_profiles")).toBe(4);
  });

  it("mochi_app cannot change the e-mail or create users; it can rename itself", async () => {
    expect(await failure(q(id.g1, `update users set email = 'x@x.test' where id = '${id.g1}'`))).toMatch(/permission denied/);
    expect(await failure(q(id.g1, `update users set email_verified = false where id = '${id.g1}'`))).toMatch(/permission denied/);
    const other = randomUUID();
    expect(
      await failure(q(other, `insert into users (id, email, display_name) values ('${other}','o@x.test','O')`)),
    ).toMatch(/permission denied/);
    await q(id.g1, `update users set display_name = 'Gita G.' where id = '${id.g1}'`);
  });
});

describe("role isolation (Better Auth vs application)", () => {
  const onAuth = async (text: string) => (await authPool.query(text)).rows as Row[];
  const authFailure = async (text: string) => failure(authPool.query(text));

  it("mochi_app cannot read or write sessions, accounts or verifications", async () => {
    for (const t of ["sessions", "accounts", "verifications"]) {
      expect(await failure(q(id.g1, `select * from ${t}`)), t).toMatch(/permission denied/);
      expect(await failure(q(id.g1, `delete from ${t}`)), t).toMatch(/permission denied/);
    }
  });

  it("mochi_auth works with users and the auth tables without a user context", async () => {
    const uid = randomUUID();
    await onAuth(`insert into users (id, email, email_verified, display_name) values ('${uid}','auth-${uid}@example.test',true,'Via Auth')`);
    expect(await onAuth(`select display_name from users where id = '${uid}'`)).toEqual([{ display_name: "Via Auth" }]);
    expect((await onAuth("select count(*)::int as n from users"))[0].n).toBeGreaterThanOrEqual(7); // sees all rows
    await onAuth(
      `insert into sessions (user_id, token, expires_at) values ('${uid}','tok-${uid}', now() + interval '1 day')`,
    );
    await onAuth(`insert into accounts (user_id, provider_id, account_id) values ('${uid}','google','sub-${uid}')`);
    expect(await authFailure(`insert into accounts (user_id, provider_id, account_id) values ('${uid}','google','sub-${uid}')`)).toMatch(
      /uq_accounts_provider_account/,
    );
    await onAuth(`insert into verifications (identifier, value, expires_at) values ('x','y', now() + interval '1 hour')`);
    // the application role still cannot see that user's e-mail
    expect(await count(id.g1, "users", `id = '${uid}'`)).toBe(0);
  });

  it("mochi_auth has no access to the product tables", async () => {
    for (const t of ["lists", "list_items", "list_shares", "reservations", "gift_pools", "gift_contributions", "join_requests", "activity_events"]) {
      expect(await authFailure(`select * from ${t}`), t).toMatch(/permission denied/);
    }
    expect(await authFailure(`select mark_item_received('${id.itemFree}')`)).toMatch(/permission denied/);
  });
});

describe("share links (anonymous token path)", () => {
  it("shows the list and its open items anonymously, with no reservation data", async () => {
    const list = await q(null, `select * from guest_view_list_by_token('${LINK_TOKEN}')`);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: "Birthday", owner_display_name: "Olga Owner" });
    const items = await q(null, `select * from guest_view_items_by_token('${LINK_TOKEN}')`);
    expect(items.map((r) => r.name)).toEqual(["Reserved thing", "Free thing"]); // cleared item hidden, stable order
    for (const row of items) expect(Object.keys(row)).not.toContain("reserved");
    expect(Object.keys(items[0]).sort()).toEqual(["description", "icon", "id", "image_url", "name", "price", "priority", "url"]);
  });

  it("an unknown or revoked token yields nothing", async () => {
    expect(await q(null, `select * from guest_view_list_by_token('nope')`)).toEqual([]);
    expect(await q(null, `select * from guest_view_items_by_token('nope')`)).toEqual([]);
  });

  it("accepting a link creates the caller's own membership and keeps the link reusable", async () => {
    expect(await count(id.newbie, "lists")).toBe(0);
    const res = await q(id.newbie, `select accept_share_token('${LINK_TOKEN}') as list_id`);
    expect(res[0].list_id).toBe(id.list);
    expect(await count(id.newbie, "lists")).toBe(1);
    expect(await count(id.newbie, "reservations", "status = 'active'")).toBe(1); // a member now sees reservation status
    // idempotent
    expect((await q(id.newbie, `select accept_share_token('${LINK_TOKEN}') as list_id`))[0].list_id).toBe(id.list);
    expect(await count(id.newbie, "list_shares", `list_id = '${id.list}'`)).toBe(1);
    // link still pending for others
    expect(await q(null, `select * from guest_view_list_by_token('${LINK_TOKEN}')`)).toHaveLength(1);
    // the owner is told that someone joined (owner-safe event)
    expect(await count(id.owner, "activity_events", "event_type = 'guest_joined'")).toBe(1);
  });

  it("the owner and anonymous callers cannot accept a link", async () => {
    expect(await failure(q(id.owner, `select accept_share_token('${LINK_TOKEN}')`))).toMatch(/owner of the list/);
    expect(await failure(q(null, `select accept_share_token('${LINK_TOKEN}')`))).toMatch(/authentication required/);
    expect(await failure(q(id.x, `select accept_share_token('nope')`))).toMatch(/invalid share token/);
  });

  it("a revoked link stops working, existing members keep access", async () => {
    await q(id.owner, `update list_shares set status = 'revoked', revoked_at = now() where id = '${id.link}'`);
    expect(await q(null, `select * from guest_view_list_by_token('${LINK_TOKEN}')`)).toEqual([]);
    expect(await failure(q(id.x, `select accept_share_token('${LINK_TOKEN}')`))).toMatch(/invalid share token/);
    expect(await count(id.newbie, "lists")).toBe(1);
  });

  it("the owner can create only unclaimed pending links", async () => {
    await q(id.owner, `insert into list_shares (list_id, token) values ('${id.list}','t-${randomUUID()}')`);
    expect(
      await failure(q(id.owner, `insert into list_shares (list_id, token, user_id, status) values ('${id.list}','t-${randomUUID()}','${id.x}','accepted')`)),
    ).toMatch(/row-level security/);
  });
});

describe("targeted e-mail invitations", () => {
  const TOKEN = "mail-" + randomUUID().replace(/-/g, "");

  it("only the invited (case-insensitive) e-mail can accept, and only once", async () => {
    await q(
      id.owner,
      `insert into list_shares (list_id, token, invited_email) values ('${id.list}','${TOKEN}','Invitee@Example.TEST')`,
    );
    // not the invited address: generic error, nothing is claimed
    expect(await failure(q(id.x, `select accept_share_token('${TOKEN}')`))).toMatch(/invalid share token/);
    expect(await count(id.x, "lists")).toBe(0);
    // the invited address
    expect((await q(id.invitee, `select accept_share_token('${TOKEN}') as list_id`))[0].list_id).toBe(id.list);
    expect(await count(id.invitee, "lists")).toBe(1);
    // single use: the row is claimed, nobody else can use the token any more
    expect(await failure(q(id.x, `select accept_share_token('${TOKEN}')`))).toMatch(/invalid share token/);
    expect(await q(null, `select * from guest_view_list_by_token('${TOKEN}')`)).toEqual([]);
  });
});

describe("owner marks an item as received", () => {
  it("fulfils the reservation and clears the item without telling the owner anything", async () => {
    const reserved = await q(id.owner, `select mark_item_received('${id.itemReserved}') as r`);
    const free = await q(id.owner, `select mark_item_received('${id.itemFree}') as r`);
    expect(reserved).toEqual(free); // identical result whether or not it was reserved
    expect((await asAdmin("select status from reservations where id = $1", [reservationId]))[0].status).toBe("fulfilled");
    expect(await count(id.owner, "list_items", "is_cleared")).toBe(3);
    expect(await count(id.owner, "reservations")).toBe(0);
    expect(await count(id.owner, "activity_events", "event_type = 'item_received'")).toBe(2);
  });

  it("tells the owner WHO contributed (names only, sorted), never the split", async () => {
    const events = await q(id.owner, "select item_id, metadata from activity_events where event_type = 'item_received'");
    const byItem = Object.fromEntries(events.map((e) => [e.item_id, e.metadata]));
    // members at the end of the pool tests: the organizer and one more member
    // the ids are in the order of the names (see account.spec.ts)
    expect(byItem[id.itemReserved]).toEqual({ contributors: ["Gabo Guest", "Gita G."], contributorIds: [expect.any(String), expect.any(String)] });
    expect(byItem[id.itemFree]).toEqual({ contributors: [], contributorIds: [] }); // same shape for an item nobody reserved
    expect(JSON.stringify(events)).not.toMatch(/share|percent|%|\d{2}\.\d{2}/);
  });

  it("only the owner can do it", async () => {
    expect(await failure(q(id.g1, `select mark_item_received('${id.itemFree}')`))).toMatch(/item not found/);
    expect(await failure(q(id.x, `select mark_item_received('${id.itemFree}')`))).toMatch(/item not found/);
  });
});
