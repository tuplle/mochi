/**
 * Regressions found by the repository audit: races, the received gift, declined
 * requests, member removal and bad input.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/lib/db/client";
import { withUserContext } from "../../src/lib/db/context";
import {
  UserError,
  acceptShare,
  addItem,
  createList,
  createShareLink,
  decideJoinRequest,
  guestListView,
  joinPool,
  leaveList,
  leavePool,
  listRole,
  markItemReceived,
  ownerListView,
  removeItem,
  removeMember,
  reserveItem,
  setJoinMode,
  setShare,
  setSplitMode,
  transferOrganizer,
} from "../../src/lib/services/wishlist";
import { resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const { db, pool: appPool } = createDb(urls.app);
const admin = new Pool({ connectionString: urls.migrator });

let owner: string;
let anna: string;
let ben: string;
let cleo: string;
let listId: string;
let token: string;

const person = async (name: string) => {
  const id = randomUUID();
  await admin.query("insert into users (id, email, email_verified, display_name) values ($1,$2,true,$3)", [
    id,
    `${id}@example.test`,
    name,
  ]);
  return id;
};
const guest = async (name: string) => {
  const id = await person(name);
  await acceptShare(db, id, token);
  return id;
};
const item = async (name: string) => {
  await addItem(db, owner, listId, { name });
  return (await admin.query("select id from list_items where name = $1 and list_id = $2", [name, listId])).rows[0]
    .id as string;
};
const poolOf = async (itemId: string) =>
  (
    await admin.query(
      "select p.id from gift_pools p join reservations r on r.id = p.reservation_id where r.item_id = $1",
      [itemId],
    )
  ).rows[0]?.id as string;
const reservationStates = async (itemId: string) =>
  (await admin.query("select status from reservations where item_id = $1", [itemId])).rows.map((r) => r.status);
const view = async (who: string, itemId: string) =>
  (await guestListView(db, who, listId))!.items.find((i) => i.id === itemId)!;
const received = async (itemId: string) =>
  (await ownerListView(db, owner, listId))!.received.find((r) => r.id === itemId)!;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** An open transaction of `userId`, so a test decides when it commits. */
const asUser = async (userId: string) => {
  const client = await appPool.connect();
  await client.query("begin");
  await client.query("select set_config('app.current_user_id', $1, true)", [userId]);
  return client;
};
type Tx = Awaited<ReturnType<typeof asUser>>;
/** Runs `second` while `first` is still uncommitted; returns "ok" or the name of the error. */
const during = async (userId: string, first: (tx: Tx) => Promise<unknown>, second: () => Promise<unknown>) => {
  const tx = await asUser(userId);
  await first(tx);
  const outcome = second().then(
    () => "ok",
    (e: Error) => e.name,
  );
  await sleep(200);
  await tx.query("commit");
  tx.release();
  return outcome;
};
/** Active pools on the item with their organizer and members. */
const poolState = async (itemId: string) =>
  (
    await admin.query(
      `select p.organizer_id as organizer, r.status,
              array(select c.contributor_id::text from gift_contributions c where c.pool_id = p.id order by 1) as members
       from gift_pools p join reservations r on r.id = p.reservation_id where r.item_id = $1`,
      [itemId],
    )
  ).rows as { organizer: string; status: string; members: string[] }[];
/** The three inserts of `reserveItem`, on an open transaction. */
const reserveOn = async (tx: Tx, itemId: string, userId: string) => {
  const r = (await tx.query("insert into reservations (item_id, reserved_by) values ($1,$2) returning id", [itemId, userId])).rows[0].id;
  const p = (await tx.query("insert into gift_pools (reservation_id, organizer_id) values ($1,$2) returning id", [r, userId])).rows[0].id;
  await tx.query("insert into gift_contributions (pool_id, contributor_id) values ($1,$2)", [p, userId]);
};

beforeAll(async () => {
  await resetTestDb(urls.migrator);
  owner = await person("Olga");
  listId = await createList(db, owner, { title: "Audit" });
  token = await createShareLink(db, owner, listId);
  anna = await guest("Anna");
  ben = await guest("Ben");
  cleo = await guest("Cleo");
}, 120_000);

afterAll(async () => {
  await appPool.end();
  await admin.end();
});

describe("joining at the same moment", () => {
  it("every guest gets in, nobody hits a deadlock", async () => {
    const failed: unknown[] = [];
    for (let k = 0; k < 30; k++) {
      const id = await item(`crowd ${k}`);
      await reserveItem(db, anna, id);
      const poolId = await poolOf(id);
      const results = await Promise.allSettled([joinPool(db, ben, poolId), joinPool(db, cleo, poolId)]);
      failed.push(...results.filter((r) => r.status === "rejected"));
    }
    expect(failed).toHaveLength(0);
  }, 60_000);
});

describe("received gifts", () => {
  it("a second 'received' keeps the names", async () => {
    const id = await item("twice");
    await reserveItem(db, anna, id);
    await markItemReceived(db, owner, id);
    await markItemReceived(db, owner, id);
    expect((await received(id)).contributors).toEqual(["Anna"]);
  });

  it("two givers with the same name are both listed", async () => {
    const otherAnna = await guest("Anna");
    const id = await item("same name");
    await reserveItem(db, anna, id);
    await joinPool(db, otherAnna, await poolOf(id));
    await markItemReceived(db, owner, id);
    expect((await received(id)).contributors).toEqual(["Anna", "Anna"]);
  });

  it("members keep the split, also after one of them leaves the list; nobody else sees it", async () => {
    const dan = await guest("Dan");
    const id = await item("finished");
    await reserveItem(db, anna, id);
    const poolId = await poolOf(id);
    await joinPool(db, dan, poolId);
    await markItemReceived(db, owner, id);
    await leaveList(db, dan, listId);

    const finished = (await guestListView(db, anna, listId))!.finished.find((f) => f.id === id)!;
    expect(finished.members.map((m) => [m.name, m.share])).toEqual([
      ["Anna", 50],
      ["Dan", 50],
    ]);
    expect((await guestListView(db, ben, listId))!.finished.map((f) => f.id)).not.toContain(id);
    // a finished pool is history: nobody joins or leaves it any more
    await expect(joinPool(db, ben, poolId)).rejects.toBeInstanceOf(UserError);
    await expect(leavePool(db, anna, poolId)).rejects.toBeInstanceOf(UserError);
  });
});

describe("reserve and 'received' at the same moment", () => {
  it("an uncommitted reservation is fulfilled by the owner's 'received'", async () => {
    const id = await item("race 1");
    const tx = await asUser(anna);
    await tx.query("insert into reservations (item_id, reserved_by) values ($1,$2)", [id, anna]);
    const receiving = markItemReceived(db, owner, id);
    await sleep(200);
    await tx.query("commit");
    tx.release();
    await receiving;
    expect(await reservationStates(id)).toEqual(["fulfilled"]);
  });

  it("a reservation that arrives during 'received' is refused", async () => {
    const id = await item("race 2");
    const ownerTx = await asUser(owner);
    await ownerTx.query("select mark_item_received($1)", [id]);
    const reserving = reserveItem(db, anna, id).then(
      () => "reserved",
      (e: Error) => e.name,
    );
    await sleep(200);
    await ownerTx.query("commit");
    ownerTx.release();
    expect(await reserving).toBe("UserError");
    expect(await reservationStates(id)).toEqual([]);
  });
});

describe("declined join request", () => {
  it("the guest is told", async () => {
    const id = await item("declined");
    await reserveItem(db, anna, id);
    const poolId = await poolOf(id);
    await setJoinMode(db, anna, poolId, "approval_required");
    await joinPool(db, cleo, poolId);
    const request = (await view(anna, id)).reservation!.requests[0];
    await decideJoinRequest(db, anna, request.id, false);
    expect((await view(cleo, id)).reservation).toMatchObject({ hasDeclinedRequest: true, hasPendingRequest: false });
  });
});

describe("removing a member", () => {
  it("shows the owner who is on the list, by name", async () => {
    const names = (await ownerListView(db, owner, listId))!.people.map((p) => p.name);
    expect(names).toEqual([...names].sort());
    expect(names).toEqual(expect.arrayContaining(["Anna", "Ben", "Cleo"]));
  });

  it("locks the person out, hands their gift on and frees their solo gift", async () => {
    const eve = await guest("Eve");
    const shared = await item("shared by eve");
    await reserveItem(db, eve, shared);
    await joinPool(db, ben, await poolOf(shared));
    const solo = await item("only eve");
    await reserveItem(db, eve, solo);
    const joined = await item("eve joined");
    await reserveItem(db, anna, joined);
    await joinPool(db, eve, await poolOf(joined));

    const before = (await ownerListView(db, owner, listId))!;
    await removeMember(db, owner, listId, eve);
    const after = (await ownerListView(db, owner, listId))!;

    // the owner learns nothing from it: only the name disappears
    expect(after).toEqual({ ...before, people: before.people.filter((p) => p.userId !== eve) });

    expect(await listRole(db, eve, listId)).toBeNull();
    await expect(acceptShare(db, eve, token)).rejects.toBeInstanceOf(UserError);
    expect((await view(ben, shared)).reservation).toMatchObject({ role: "organizer" });
    expect((await view(ben, solo)).reservation).toBeNull();
    expect((await view(anna, joined)).reservation!.members!.map((m) => [m.name, m.share])).toEqual([["Anna", 100]]);
  });

  it("only the owner can remove people", async () => {
    await expect(removeMember(db, anna, listId, ben)).rejects.toBeInstanceOf(UserError);
    await expect(removeMember(db, owner, listId, owner)).rejects.toBeInstanceOf(UserError);
    expect(await listRole(db, ben, listId)).toBe("guest");
  });
});

describe("removing a reserved wish", () => {
  it("still works with a pool behind it", async () => {
    const id = await item("removed");
    await reserveItem(db, anna, id);
    await removeItem(db, owner, id);
    expect(await reservationStates(id)).toEqual([]);
  });
});

describe("bad input", () => {
  it("a price that cannot be read is an error, not a silent blank", async () => {
    for (const price of ["€89", "1.234,50", "89.999"]) {
      await expect(addItem(db, owner, listId, { name: "x", price })).rejects.toBeInstanceOf(UserError);
    }
    await addItem(db, owner, listId, { name: "no price", price: "" });
  });

  it("a share that rounds to zero is an error, not a crash", async () => {
    const id = await item("tiny share");
    await reserveItem(db, anna, id);
    await expect(setShare(db, anna, await poolOf(id), anna, "0.001")).rejects.toBeInstanceOf(UserError);
  });
});

describe("removing a member while they are busy", () => {
  it("frees what they were reserving", async () => {
    const eve = await guest("Eve 1");
    const id = await item("in flight reserve");
    expect(await during(eve, (tx) => reserveOn(tx, id, eve), () => removeMember(db, owner, listId, eve))).toBe("ok");
    expect((await poolState(id)).filter((p) => p.status === "active")).toEqual([]);
    expect(await reservationStates(id)).toEqual(["cancelled"]);
  });

  it("refuses a reservation that arrives during the removal", async () => {
    const eve = await guest("Eve 2");
    const id = await item("late reserve");
    const outcome = await during(
      owner,
      (tx) => tx.query("select remove_list_member($1, $2)", [listId, eve]),
      () => reserveItem(db, eve, id),
    );
    expect(outcome).toBe("UserError");
    expect(await reservationStates(id)).toEqual([]);
  });

  it("cannot be undone by the person leaving at that moment", async () => {
    const eve = await guest("Eve 4");
    const outcome = await during(
      owner,
      (tx) => tx.query("select remove_list_member($1, $2)", [listId, eve]),
      () => leaveList(db, eve, listId),
    );
    expect(outcome).toBe("UserError");
    await expect(acceptShare(db, eve, token)).rejects.toBeInstanceOf(UserError);
  });

  it("takes them out of the pool they were joining", async () => {
    const eve = await guest("Eve 3");
    const id = await item("in flight join");
    await reserveItem(db, anna, id);
    const poolId = await poolOf(id);
    await during(
      eve,
      (tx) => tx.query("insert into gift_contributions (pool_id, contributor_id) values ($1,$2)", [poolId, eve]),
      () => removeMember(db, owner, listId, eve),
    );
    expect((await poolState(id))[0].members).toEqual([anna]);
  });
});

describe("the organizer is always a member", () => {
  const pair = async (name: string) => {
    const a = await guest(`${name} A`);
    const b = await guest(`${name} B`);
    const id = await item(name);
    await reserveItem(db, a, id);
    const poolId = await poolOf(id);
    await joinPool(db, b, poolId);
    return { a, b, id, poolId };
  };

  it("no handover to someone who is just leaving the pool", async () => {
    const { a, b, id, poolId } = await pair("leaving pool");
    const outcome = await during(b, (tx) => tx.query("select leave_pool($1)", [poolId]), () => transferOrganizer(db, a, poolId, b));
    expect(outcome).toBe("UserError");
    expect((await poolState(id))[0]).toMatchObject({ organizer: a, members: [a] });
  });

  it("no handover to someone who is just leaving the list", async () => {
    const { a, b, id, poolId } = await pair("leaving list");
    const outcome = await during(b, (tx) => tx.query("select leave_list($1)", [listId]), () => transferOrganizer(db, a, poolId, b));
    expect(outcome).toBe("UserError");
    expect((await poolState(id))[0]).toMatchObject({ organizer: a, members: [a] });
  });

  it("nobody leaves the list while being made organizer", async () => {
    const { a, b, id, poolId } = await pair("being promoted");
    const outcome = await during(
      a,
      (tx) => tx.query("update gift_pools set organizer_id = $1 where id = $2", [b, poolId]),
      () => leaveList(db, b, listId),
    );
    expect(outcome).toBe("UserError");
    expect((await poolState(id))[0].members).toEqual([a, b].sort());
  });

  it("no pool without members when the heir leaves during a removal", async () => {
    const { a, b, id, poolId } = await pair("heir leaves");
    await setShare(db, a, poolId, b, "20"); // manual split: leaving does not rebalance
    await during(b, (tx) => tx.query("select leave_list($1)", [listId]), () => removeMember(db, owner, listId, a));
    expect((await poolState(id)).filter((p) => p.status === "active")).toEqual([]);
  });
});

describe("leaving the list as organizer", () => {
  it("frees a gift held alone", async () => {
    const eve = await guest("Solo Eve");
    const id = await item("held alone");
    await reserveItem(db, eve, id);
    await leaveList(db, eve, listId);
    expect(await reservationStates(id)).toEqual(["cancelled"]);
    expect(await poolState(id)).toEqual([]);
    expect((await view(anna, id)).reservation).toBeNull();
  });

  it("is refused while others are in the gift", async () => {
    const eve = await guest("Shared Eve");
    const id = await item("shared, organizer leaving");
    await reserveItem(db, eve, id);
    await joinPool(db, ben, await poolOf(id));
    await expect(leaveList(db, eve, listId)).rejects.toThrow("transfer the organizer role of shared gifts first");
    expect(await reservationStates(id)).toEqual(["active"]);
  });

  it("is refused when somebody joins at that moment", async () => {
    const eve = await guest("Racing Eve");
    const id = await item("join while leaving");
    await reserveItem(db, eve, id);
    const poolId = await poolOf(id);
    const outcome = await during(
      ben,
      (tx) => tx.query("insert into gift_contributions (pool_id, contributor_id) values ($1,$2)", [poolId, ben]),
      () => leaveList(db, eve, listId),
    );
    expect(outcome).toBe("UserError");
    expect((await poolState(id))[0].members).toEqual([eve, ben].sort());
  });

  it("does not let anyone into the gift being freed", async () => {
    const eve = await guest("Leaving Eve");
    const id = await item("leave while joining");
    await reserveItem(db, eve, id);
    const poolId = await poolOf(id);
    const outcome = await during(eve, (tx) => tx.query("select leave_list($1)", [listId]), () => joinPool(db, ben, poolId));
    expect(outcome).toBe("UserError");
    expect(await poolState(id)).toEqual([]);
  });
});

describe("a finished gift is read-only", () => {
  const finishedPool = async (name: string) => {
    const other = await guest(`${name} B`);
    const id = await item(name);
    await reserveItem(db, anna, id);
    const poolId = await poolOf(id);
    await joinPool(db, other, poolId);
    return { other, id, poolId };
  };

  it("the former organizer cannot rewrite it", async () => {
    const { other, id, poolId } = await finishedPool("rewrite");
    await markItemReceived(db, owner, id);
    await expect(setShare(db, anna, poolId, other, "1")).rejects.toBeInstanceOf(UserError);
    await expect(setJoinMode(db, anna, poolId, "approval_required")).rejects.toBeInstanceOf(UserError);
    await expect(transferOrganizer(db, anna, poolId, other)).rejects.toBeInstanceOf(UserError);
    const state = await admin.query(
      `select p.organizer_id, p.join_mode, p.split_mode, c.share_percentage::float as share
       from gift_pools p join gift_contributions c on c.pool_id = p.id and c.contributor_id = $2 where p.id = $1`,
      [poolId, other],
    );
    expect(state.rows[0]).toEqual({ organizer_id: anna, join_mode: "open", split_mode: "auto", share: 50 });
  });

  it("the owner can neither delete nor change the wish it belongs to", async () => {
    const { id } = await finishedPool("kept");
    await markItemReceived(db, owner, id);
    // a stale page must not report success for something that did not happen
    await expect(removeItem(db, owner, id)).rejects.toThrow("That is no longer there.");
    const changed = await withUserContext(db, owner, (tx) =>
      tx.execute(sql`update list_items set name = 'changed' where id = ${id}`),
    );
    expect(changed.rowCount).toBe(0);
    expect((await guestListView(db, anna, listId))!.finished).toContainEqual(expect.objectContaining({ id, name: "kept" }));
  });

  it("survives a sole organizer who leaves at the moment it is received", async () => {
    const id = await item("leave while received");
    await reserveItem(db, anna, id);
    const poolId = await poolOf(id);
    const outcome = await during(owner, (tx) => tx.query("select mark_item_received($1)", [id]), () => leavePool(db, anna, poolId));
    expect(outcome).toBe("UserError");
    expect(await reservationStates(id)).toEqual(["fulfilled"]);
    expect((await guestListView(db, anna, listId))!.finished.map((f) => f.id)).toContain(id);
  });

  it("nobody slips in while it is being received", async () => {
    const late = await guest("Late");
    const id = await item("late join");
    await reserveItem(db, anna, id);
    const poolId = await poolOf(id);
    const outcome = await during(owner, (tx) => tx.query("select mark_item_received($1)", [id]), () => joinPool(db, late, poolId));
    expect(outcome).toBe("UserError");
    expect((await poolState(id))[0].members).toEqual([anna]);
  });

  it("a join in flight is counted among the givers", async () => {
    const joiner = await guest("Zed");
    const id = await item("join first");
    await reserveItem(db, anna, id);
    const poolId = await poolOf(id);
    await during(
      joiner,
      (tx) => tx.query("insert into gift_contributions (pool_id, contributor_id) values ($1,$2)", [poolId, joiner]),
      () => markItemReceived(db, owner, id),
    );
    expect((await received(id)).contributors).toEqual(["Anna", "Zed"]);
  });
});

describe("something disappears under the caller", () => {
  it("reserving a wish that is being removed is a message, not a crash", async () => {
    const id = await item("removed while reserving");
    const outcome = await during(
      owner,
      (tx) => tx.query("delete from list_items where id = $1", [id]),
      () => reserveItem(db, anna, id),
    );
    expect(outcome).toBe("UserError");
  });

  it("joining a gift that is being given up is a message, not a crash", async () => {
    const id = await item("given up while joining");
    await reserveItem(db, anna, id);
    const poolId = await poolOf(id);
    const outcome = await during(anna, (tx) => tx.query("select leave_pool($1)", [poolId]), () => joinPool(db, ben, poolId));
    expect(outcome).toBe("UserError");
  });

  it("setting the share of someone who is leaving does not deadlock", async () => {
    const id = await item("share while leaving");
    await reserveItem(db, anna, id);
    const poolId = await poolOf(id);
    await joinPool(db, ben, poolId);
    // the two steps of leave_pool, with the organizer's edit arriving in between
    const leaving = await admin.connect();
    await leaving.query("begin");
    await leaving.query("select 1 from gift_pools where id = $1 for update", [poolId]);
    const editing = setShare(db, anna, poolId, ben, "20").then(
      () => "ok",
      (e: Error) => e.name,
    );
    await sleep(200);
    const left = await leaving.query("delete from gift_contributions where pool_id = $1 and contributor_id = $2", [poolId, ben]).then(
      () => "ok",
      (e: { code?: string }) => e.code,
    );
    await leaving.query("commit");
    leaving.release();
    // no deadlock: the leaver got through, and the organizer is told that nothing changed
    expect([left, await editing]).toEqual(["ok", "UserError"]);
  });
});

describe("a deadlock", () => {
  it("is retried: both callers get through", async () => {
    const takeBoth = (first: number, second: number) =>
      withUserContext(db, anna, async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(${first})`);
        await sleep(100);
        await tx.execute(sql`select pg_advisory_xact_lock(${second})`);
        return "ok";
      });
    await expect(Promise.all([takeBoth(1, 2), takeBoth(2, 1)])).resolves.toEqual(["ok", "ok"]);
  });
});

describe("an organizer command that changes nothing", () => {
  it("is an error for the former organizer, not a success", async () => {
    const id = await item("handed over");
    await reserveItem(db, anna, id);
    const poolId = await poolOf(id);
    await joinPool(db, ben, poolId);
    await joinPool(db, cleo, poolId);
    await transferOrganizer(db, anna, poolId, ben);
    await setJoinMode(db, ben, poolId, "approval_required");
    await joinPool(db, await guest("Dana"), poolId);
    const request = (await view(ben, id)).reservation!.requests[0];
    // what anna's old tab can still send
    for (const stale of [
      () => transferOrganizer(db, anna, poolId, cleo),
      () => setJoinMode(db, anna, poolId, "open"),
      () => setSplitMode(db, anna, poolId, "manual"),
      () => setShare(db, anna, poolId, cleo, "10"),
      () => decideJoinRequest(db, anna, request.id, true),
    ]) {
      await expect(stale()).rejects.toBeInstanceOf(UserError);
    }
    expect((await poolState(id))[0].organizer).toBe(ben);
    expect((await view(ben, id)).reservation).toMatchObject({ joinMode: "approval_required", splitMode: "auto", requests: [{ id: request.id }] });
  });
});

describe("a join request of somebody who is in by now", () => {
  it("is not shown to the organizer any more", async () => {
    const id = await item("opened up");
    await reserveItem(db, anna, id);
    const poolId = await poolOf(id);
    await setJoinMode(db, anna, poolId, "approval_required");
    await joinPool(db, ben, poolId);
    await setJoinMode(db, anna, poolId, "open");
    await joinPool(db, ben, poolId);
    expect((await view(anna, id)).reservation!.requests).toEqual([]);
  });
});
