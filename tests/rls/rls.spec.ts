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
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import dotenv from "dotenv";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/lib/db/client";
import { withUserContext } from "../../src/lib/db/context";

dotenv.config({ quiet: true });

const APP_URL = process.env.DATABASE_URL_TEST;
const MIGRATOR_URL = process.env.DATABASE_URL_TEST_MIGRATOR;
if (!APP_URL || !MIGRATOR_URL) {
  throw new Error("DATABASE_URL_TEST and DATABASE_URL_TEST_MIGRATOR must be set (see .env.example)");
}
if (!APP_URL.endsWith("/mochi_test") || !MIGRATOR_URL.endsWith("/mochi_test")) {
  throw new Error("refusing to run: test URLs must point at the mochi_test database");
}

const owner = new Pool({ connectionString: MIGRATOR_URL }); // schema owner: bypasses RLS, used for seeding/inspection
const { db, pool: appPool } = createDb(APP_URL);

const id = {
  owner: randomUUID(),
  g1: randomUUID(), // reserver / organizer
  g2: randomUUID(), // guest, joins the pool
  g3: randomUUID(), // guest without can_reserve
  x: randomUUID(), // outsider
  newbie: randomUUID(), // joins through a link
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
  await asAdmin("DROP SCHEMA IF EXISTS drizzle CASCADE");
  await asAdmin("DROP SCHEMA IF EXISTS public CASCADE");
  await asAdmin("CREATE SCHEMA public");
  execFileSync("npx", ["drizzle-kit", "migrate"], {
    env: { ...process.env, DATABASE_URL_MIGRATOR: MIGRATOR_URL },
    stdio: "pipe",
  });

  for (const [key, name] of [
    ["owner", "Olga Owner"],
    ["g1", "Gita Guest"],
    ["g2", "Gabo Guest"],
    ["g3", "Gero ViewOnly"],
    ["x", "Xena Outsider"],
    ["newbie", "Nina Newbie"],
  ] as const) {
    await asAdmin(
      "INSERT INTO users (id, email, display_name, oauth_provider, oauth_subject) VALUES ($1,$2,$3,'test',$4)",
      [id[key], `${key}@example.test`, name, id[key]],
    );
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
  await q(
    id.g1,
    `insert into gift_contributions (pool_id, contributor_id, share_percentage) values ('${poolId}','${id.g1}',60)`,
  );
  await q(
    id.g1,
    `insert into activity_events (list_id, actor_id, item_id, event_type, visibility_scope)
     values ('${id.list}','${id.g1}','${id.itemReserved}','item_reserved','guest_only')`,
  );
  await q(
    id.owner,
    `insert into activity_events (list_id, actor_id, event_type, visibility_scope)
     values ('${id.list}','${id.owner}','item_added','owner_safe')`,
  );
}, 120_000);

afterAll(async () => {
  await appPool.end();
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
    expect(rows.map((r) => r.visibility_scope)).toEqual(["owner_safe"]);
    expect(await count(id.owner, "activity_events", "event_type = 'item_reserved'")).toBe(0);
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
    ).toMatch(/row-level security/);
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
    await q(id.g2, `update reservations set status = 'cancelled', cancelled_at = now() where id = '${res[0].id}'`);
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

  it("guests see the guest-only activity", async () => {
    expect(await count(id.g2, "activity_events")).toBe(2);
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

describe("gift pool rules", () => {
  it("an open pool lets a guest add their own contribution", async () => {
    await q(id.g2, `insert into gift_contributions (pool_id, contributor_id, share_percentage) values ('${poolId}','${id.g2}',30)`);
    expect(await count(id.g2, "gift_contributions")).toBe(2); // now a member: sees everyone
    expect(await count(id.g1, "gift_contributions")).toBe(2);
    expect(await count(id.owner, "gift_contributions")).toBe(0);
  });

  it("percentages of a pool cannot exceed 100", async () => {
    // 60 + 30 already; a guest raising theirs to 50 would make 110
    expect(
      await failure(q(id.g2, `update gift_contributions set share_percentage = 50 where contributor_id = '${id.g2}'`)),
    ).toMatch(/must not exceed 100/);
  });

  it("an approval-required pool rejects a contribution without an approved request", async () => {
    await q(id.g1, `update gift_pools set join_mode = 'approval_required' where id = '${poolId}'`);
    expect(
      await failure(q(id.g3, `insert into gift_contributions (pool_id, contributor_id, share_percentage) values ('${poolId}','${id.g3}',5)`)),
    ).toMatch(/row-level security/);
    await q(id.g3, `insert into join_requests (pool_id, user_id) values ('${poolId}','${id.g3}')`);
    expect(await count(id.owner, "join_requests")).toBe(0);
    await q(id.g1, `update join_requests set status = 'approved', decided_at = now() where user_id = '${id.g3}'`);
    await q(id.g3, `insert into gift_contributions (pool_id, contributor_id, share_percentage) values ('${poolId}','${id.g3}',5)`);
    expect(await count(id.g3, "gift_contributions")).toBe(3);
  });

  it("the organizer role can be transferred only to a pool member", async () => {
    expect(await failure(q(id.g1, `update gift_pools set organizer_id = '${id.x}' where id = '${poolId}'`))).toMatch(
      /row-level security/,
    );
    await q(id.g1, `update gift_pools set organizer_id = '${id.g2}' where id = '${poolId}'`);
    expect((await q(id.g2, "select organizer_id from gift_pools"))[0].organizer_id).toBe(id.g2);
    // the former organizer can no longer change the pool
    await q(id.g1, `update gift_pools set join_mode = 'open' where id = '${poolId}'`);
    expect((await q(id.g1, "select join_mode from gift_pools"))[0].join_mode).toBe("approval_required");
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
    for (const t of ["users", "lists", "list_items", "list_shares", "reservations", "gift_pools", "gift_contributions", "activity_events", "subscriptions"]) {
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

  it("app_user cannot grant themselves a plan or change their email", async () => {
    expect(await failure(q(id.g1, `update users set plan = 'supporter' where id = '${id.g1}'`))).toMatch(/permission denied/);
    expect(await failure(q(id.g1, `update users set email = 'x@x.test' where id = '${id.g1}'`))).toMatch(/permission denied/);
    await q(id.g1, `update users set display_name = 'Gita G.' where id = '${id.g1}'`);
  });

  it("a user can only create their own row, on the free plan", async () => {
    const other = randomUUID();
    expect(
      await failure(q(id.g1, `insert into users (id, email, display_name, oauth_provider, oauth_subject) values ('${other}','o@x.test','O','t','${other}')`)),
    ).toMatch(/row-level security/);
    const mine = randomUUID();
    expect(
      await failure(q(mine, `insert into users (id, email, display_name, oauth_provider, oauth_subject, plan) values ('${mine}','p@x.test','P','t','${mine}','supporter')`)),
    ).toMatch(/row-level security/);
    await q(mine, `insert into users (id, email, display_name, oauth_provider, oauth_subject) values ('${mine}','q@x.test','Q','t','${mine}')`);
    // log-in lookup works without a user context
    const found = await q(null, `select find_user_id_by_oauth('t','${mine}') as uid`);
    expect(found[0].uid).toBe(mine);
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
    expect(Object.keys(items[0]).sort()).toEqual(["description", "id", "image_url", "name", "price", "priority", "url"]);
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

  it("only the owner can do it", async () => {
    expect(await failure(q(id.g1, `select mark_item_received('${id.itemFree}')`))).toMatch(/item not found/);
    expect(await failure(q(id.x, `select mark_item_received('${id.itemFree}')`))).toMatch(/item not found/);
  });
});
