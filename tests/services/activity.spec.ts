/** The activity feed: who learns what. The owner must never learn anything about gifts. */
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/lib/db/client";
import { activityFeed } from "../../src/lib/services/activity";
import {
  acceptShare,
  addItem,
  createList,
  createShareLink,
  decideJoinRequest,
  guestListView,
  joinPool,
  leaveList,
  leavePool,
  markItemReceived,
  ownerListView,
  removeItem,
  removeMember,
  reserveItem,
  setJoinMode,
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
  return (await ownerListView(db, owner, listId))!.items.find((i) => i.name === name)!.id;
};
const reservation = async (who: string, itemId: string) =>
  (await guestListView(db, who, listId))!.items.find((i) => i.id === itemId)!.reservation!;
/** The feed as short lines, oldest first; `about` narrows it to one wish. */
const feed = async (who: string, about?: string) =>
  (await activityFeed(db, who))
    .filter((e) => !about || e.itemName === about)
    .map((e) => [e.type, e.actorName, e.itemName].map((v) => v ?? "-").join(" "))
    .reverse();

beforeAll(async () => {
  await resetTestDb(urls.migrator);
  owner = await person("Olga");
  listId = await createList(db, owner, { title: "Feed" });
  token = await createShareLink(db, owner, listId);
  anna = await guest("Anna");
  ben = await guest("Ben");
  cleo = await guest("Cleo");
}, 120_000);

afterAll(async () => {
  await appPool.end();
  await admin.end();
});

describe("what each person learns", () => {
  it("the owner is told who joined, nobody else is", async () => {
    expect((await feed(owner)).sort()).toEqual(["guest_joined Anna -", "guest_joined Ben -", "guest_joined Cleo -"]);
    expect(await feed(anna)).toEqual([]);
    expect((await activityFeed(db, owner))[0]).toMatchObject({ listId, listTitle: "Feed" });
  });

  it("guests are told about a new wish, its author is not", async () => {
    await item("Bike");
    expect(await feed(anna, "Bike")).toEqual(["item_added Olga Bike"]);
    expect(await feed(owner, "Bike")).toEqual([]);
  });

  it("a reservation and a release are news without a name", async () => {
    const bike = (await ownerListView(db, owner, listId))!.items[0].id;
    await reserveItem(db, anna, bike);
    expect(await feed(ben, "Bike")).toEqual(["item_added Olga Bike", "item_reserved - Bike"]);
    expect(await feed(anna, "Bike")).toEqual(["item_added Olga Bike"]);
    await leavePool(db, anna, (await reservation(anna, bike)).poolId);
    expect(await feed(ben, "Bike")).toEqual(["item_added Olga Bike", "item_reserved - Bike", "item_released - Bike"]);
    expect(await feed(anna, "Bike")).toEqual(["item_added Olga Bike"]);
  });

  it("joining and leaving a gift is news for its members only", async () => {
    const id = await item("Tent");
    await reserveItem(db, anna, id);
    const { poolId } = await reservation(anna, id);
    await joinPool(db, ben, poolId);
    expect(await feed(anna, "Tent")).toEqual(["item_added Olga Tent", "pool_joined Ben Tent"]);
    expect(await feed(cleo, "Tent")).toEqual(["item_added Olga Tent", "item_reserved - Tent"]);
    await leavePool(db, ben, poolId);
    expect(await feed(anna, "Tent")).toEqual(["item_added Olga Tent", "pool_joined Ben Tent", "pool_left Ben Tent"]);
    expect(await feed(cleo, "Tent")).toEqual(["item_added Olga Tent", "item_reserved - Tent"]);
  });

  it("an approved request is news for the organizer", async () => {
    const id = await item("Kayak");
    await reserveItem(db, anna, id);
    const { poolId } = await reservation(anna, id);
    await setJoinMode(db, anna, poolId, "approval_required");
    await joinPool(db, ben, poolId);
    await decideJoinRequest(db, anna, (await reservation(anna, id)).requests![0].id, true);
    await joinPool(db, ben, poolId);
    expect(await feed(anna, "Kayak")).toContain("pool_joined Ben Kayak");
  });

  it("a later gift for the same wish does not show who was in the earlier one", async () => {
    const id = await item("Lamp");
    await reserveItem(db, anna, id);
    const { poolId } = await reservation(anna, id);
    await joinPool(db, ben, poolId);
    await leavePool(db, ben, poolId);
    await leavePool(db, anna, poolId);
    await reserveItem(db, cleo, id);
    expect((await feed(cleo, "Lamp")).filter((e) => e.startsWith("pool_"))).toEqual([]);
  });

  it("a received gift is news for the guests, without the contributors", async () => {
    const id = await item("Book");
    await reserveItem(db, anna, id);
    await markItemReceived(db, owner, id);
    expect(await feed(cleo, "Book")).toContain("item_received Olga Book");
    expect(await feed(owner, "Book")).toEqual([]);
    const entry = (await activityFeed(db, cleo)).find((e) => e.type === "item_received" && e.itemName === "Book");
    expect(JSON.stringify(entry)).not.toContain("Anna");
  });

  it("the owner's feed holds nothing but people coming and going", async () => {
    const types = new Set((await activityFeed(db, owner)).map((e) => e.type));
    expect([...types]).toEqual(["guest_joined"]);
  });

  it("a removed wish disappears with its entries", async () => {
    const id = await item("Mistake");
    await removeItem(db, owner, id);
    expect((await activityFeed(db, anna)).filter((e) => e.type === "item_added" && !["Bike", "Tent", "Kayak", "Lamp", "Book"].includes(e.itemName!))).toEqual([]);
  });

  it("the owner still knows the name of somebody who left", async () => {
    const dan = await guest("Dan");
    await leaveList(db, dan, listId);
    expect((await feed(owner)).filter((e) => e.includes("Dan"))).toEqual(["guest_joined Dan -", "guest_left Dan -"]);
    expect(await activityFeed(db, dan)).toEqual([]);
  });

  it("nobody else sees anything", async () => {
    expect(await activityFeed(db, await person("Stranger"))).toEqual([]);
  });
});

describe("events never get in the way", () => {
  it("removing a person with a shared gift works", async () => {
    const eve = await guest("Eve");
    const id = await item("Drone");
    await reserveItem(db, eve, id);
    await joinPool(db, ben, (await reservation(eve, id)).poolId);
    await removeMember(db, owner, listId, eve);
    expect(await feed(ben, "Drone")).toContain("pool_left - Drone");
  });

  it("a list with gifts on it can still be deleted", async () => {
    await admin.query("delete from lists where id = $1", [listId]);
    expect((await admin.query("select 1 from activity_events")).rows).toEqual([]);
  });
});
