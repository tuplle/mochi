/** Stage 12: what was added to wishes and lists. */
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/lib/db/client";
import {
  acceptShare,
  addItem,
  createList,
  createShareLink,
  guestListView,
  joinPool,
  markItemReceived,
  ownerListView,
  reserveItem,
  updateItem,
  publicListByToken,
  updateList,
} from "../../src/lib/services/wishlist";
import { WISH_ICON_KEYS } from "../../src/lib/wish-icons";
import { resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const { db, pool: appPool } = createDb(urls.app);
const admin = new Pool({ connectionString: urls.migrator });

const person = async (name: string) => {
  const id = randomUUID();
  await admin.query("insert into users (id, email, email_verified, display_name) values ($1,$2,true,$3)", [
    id,
    `${name.toLowerCase()}-${id}@example.test`,
    name,
  ]);
  return id;
};
/** A list of a new owner with the given people on it. */
const family = async (title: string, ...guests: string[]) => {
  const owner = await person(`${title}Owner`);
  const listId = await createList(db, owner, { title });
  const token = await createShareLink(db, owner, listId);
  for (const g of guests) await acceptShare(db, g, token);
  return { owner, listId, token };
};
const items = async (owner: string, listId: string) => (await ownerListView(db, owner, listId))!.items;
const wish = async (owner: string, listId: string, input: Record<string, string>) => {
  await addItem(db, owner, listId, input);
  return (await items(owner, listId)).find((i) => i.name === input.name)!.id;
};
/** A gift organized by the first person, joined by the others. */
const gift = async (listId: string, itemId: string, organizer: string, ...others: string[]) => {
  await reserveItem(db, organizer, itemId);
  const { poolId } = (await guestListView(db, organizer, listId))!.items.find((i) => i.id === itemId)!.reservation!;
  for (const o of others) await joinPool(db, o, poolId);
};

beforeAll(async () => {
  await resetTestDb(urls.migrator);
}, 120_000);

afterAll(async () => {
  await appPool.end();
  await admin.end();
});

describe("receiving a gift", () => {
  it("tells the owner who gave it, by name, and nobody when nobody did", async () => {
    const [zoe, abe] = [await person("Zoe"), await person("Abe")];
    const { owner, listId } = await family("Celebrate", zoe, abe);
    const shared = await wish(owner, listId, { name: "Sled" });
    const alone = await wish(owner, listId, { name: "Hat" });
    await gift(listId, shared, zoe, abe);
    expect(await markItemReceived(db, owner, shared)).toEqual({ itemId: shared, name: "Sled", contributors: ["Abe", "Zoe"] });
    expect(await markItemReceived(db, owner, alone)).toEqual({ itemId: alone, name: "Hat", contributors: [] });
    // a second tab, or a response that got lost: the same names again
    expect((await markItemReceived(db, owner, shared)).contributors).toEqual(["Abe", "Zoe"]);
  });
});

describe("wish icons", () => {
  it("shows the chosen icon to the owner, the guest and the visitor of the link; anything else is the gift", async () => {
    const ida = await person("Ida");
    const { owner, listId, token } = await family("Icons", ida);
    const bike = await wish(owner, listId, { name: "Bike", icon: "bike" });
    await wish(owner, listId, { name: "Box", icon: "gift" });
    await wish(owner, listId, { name: "Odd", icon: "constructor" });
    const icons = async () => Object.fromEntries((await items(owner, listId)).map((i) => [i.name, i.icon]));
    expect(await icons()).toEqual({ Bike: "bike", Box: null, Odd: null });
    expect((await guestListView(db, ida, listId))!.items.find((i) => i.id === bike)!.icon).toBe("bike");
    expect((await publicListByToken(db, token))!.items.find((i) => i.id === bike)!.icon).toBe("bike");

    await updateItem(db, owner, bike, { name: "Bike", icon: "book" });
    expect((await icons()).Bike).toBe("book");
    await markItemReceived(db, owner, bike);
    expect((await ownerListView(db, owner, listId))!.received[0].icon).toBe("book");
  });

  it("is checked by the database: every icon of the picker and nothing else", async () => {
    const { owner, listId } = await family("Keys");
    const id = await wish(owner, listId, { name: "Any" });
    const set = (icon: string) => admin.query("update list_items set icon = $1 where id = $2", [icon, id]);
    for (const key of WISH_ICON_KEYS) await set(key);
    expect(WISH_ICON_KEYS).toHaveLength(24);
    await expect(set("nope")).rejects.toThrow(/list_items_icon_check/);
  });
});

describe("the event date of a list", () => {
  it("is set with the list or later, shown to everybody and can be taken away again", async () => {
    const [dan, gus] = [await person("Dan"), await person("Gus")];
    const listId = await createList(db, dan, { title: "Wedding", eventDate: "2027-06-12" });
    const token = await createShareLink(db, dan, listId);
    await acceptShare(db, gus, token);
    const owners = async () => (await ownerListView(db, dan, listId))!.list.eventDate;
    expect(await owners()).toBe("2027-06-12");
    expect((await guestListView(db, gus, listId))!.list.eventDate).toBe("2027-06-12");
    expect((await publicListByToken(db, token))!.eventDate).toBe("2027-06-12");

    await updateList(db, dan, listId, { title: "Wedding", eventDate: "2028-02-29" });
    expect(await owners()).toBe("2028-02-29");
    await updateList(db, dan, listId, { title: "Wedding", eventDate: "" });
    expect(await owners()).toBeNull();
    expect((await publicListByToken(db, token))!.eventDate).toBeNull();
  });

  it("refuses what is not a day in the calendar", async () => {
    const dot = await person("Dot");
    for (const eventDate of ["2027-02-30", "0000-01-01", "tomorrow", "12.6.2027", "2027-6-1"])
      await expect(createList(db, dot, { title: "X", eventDate }), eventDate).rejects.toThrow("Write the date as a day");
  });
});

describe("priority of a wish", () => {
  it("puts the more wanted first for the owner, the guest and the visitor of the link", async () => {
    const kim = await person("Kim");
    const { owner, listId, token } = await family("Priority", kim);
    await wish(owner, listId, { name: "Old" });
    await wish(owner, listId, { name: "Really", priority: "1" });
    const dream = await wish(owner, listId, { name: "Dream", priority: "2" });
    await wish(owner, listId, { name: "Nice", priority: "0" });
    await wish(owner, listId, { name: "Junk", priority: "7" });
    const order = ["Dream", "Really", "Old", "Nice", "Junk"];
    const mine = await items(owner, listId);
    expect(mine.map((i) => i.name)).toEqual(order);
    expect(mine.map((i) => i.priority)).toEqual([2, 1, null, null, null]);
    expect((await guestListView(db, kim, listId))!.items.map((i) => [i.name, i.priority]).slice(0, 2)).toEqual([["Dream", 2], ["Really", 1]]);
    expect((await guestListView(db, kim, listId))!.items.map((i) => i.name)).toEqual(order);
    expect((await publicListByToken(db, token))!.items.map((i) => i.name)).toEqual(order);
    expect((await publicListByToken(db, token))!.items[0].priority).toBe(2);

    await updateItem(db, owner, dream, { name: "Dream", priority: "0" });
    expect((await items(owner, listId)).map((i) => i.name)).toEqual(["Really", "Old", "Dream", "Nice", "Junk"]);
  });

  it("keeps the order whatever happens to the gifts: the owner must not learn of them from it", async () => {
    const lee = await person("Lee");
    const { owner, listId, token } = await family("Blind", lee);
    const first = await wish(owner, listId, { name: "First", priority: "1" });
    const second = await wish(owner, listId, { name: "Second", priority: "1" });
    await wish(owner, listId, { name: "Third" });
    const orders = async () => [
      (await items(owner, listId)).map((i) => i.name),
      (await guestListView(db, lee, listId))!.items.map((i) => i.name),
      (await publicListByToken(db, token))!.items.map((i) => i.name),
    ];
    const before = await orders();
    expect(before[0]).toEqual(["First", "Second", "Third"]);
    await reserveItem(db, lee, second);
    expect(await orders()).toEqual(before);
    // nor does the time of the last change move a wish
    await updateItem(db, owner, first, { name: "First", priority: "1", price: "5" });
    expect(await orders()).toEqual(before);
  });

  it("is checked by the database", async () => {
    const { owner, listId } = await family("Levels");
    const id = await wish(owner, listId, { name: "Any" });
    await expect(admin.query("update list_items set priority = 3 where id = $1", [id])).rejects.toThrow(/list_items_priority_check/);
  });
});
