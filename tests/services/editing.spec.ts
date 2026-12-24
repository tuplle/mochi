/** Editing wishes and lists, and what gift members hear about it. */
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/lib/db/client";
import { activityFeed } from "../../src/lib/services/activity";
import {
  UserError,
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
  updateList,
} from "../../src/lib/services/wishlist";
import { resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const { db, pool: appPool } = createDb(urls.app);
const admin = new Pool({ connectionString: urls.migrator });

const person = async (name: string) => {
  const id = randomUUID();
  await admin.query("insert into users (id, email, email_verified, display_name) values ($1,$2,true,$3)", [
    id,
    `${name.toLowerCase().replace(/\W/g, "-")}-${id}@example.test`,
    name,
  ]);
  return id;
};
/** A list of a new owner with the given people on it. */
const family = async (title: string, ...guests: string[]) => {
  const owner = await person(`${title} owner`);
  const listId = await createList(db, owner, { title });
  const token = await createShareLink(db, owner, listId);
  for (const g of guests) await acceptShare(db, g, token);
  return { owner, listId };
};
const items = async (owner: string, listId: string) => (await ownerListView(db, owner, listId))!.items;
const wish = async (owner: string, listId: string, input: Record<string, string>) => {
  await addItem(db, owner, listId, input);
  return (await items(owner, listId)).at(-1)!.id;
};
/** A gift organized by the first person, joined by the others. */
const gift = async (listId: string, itemId: string, organizer: string, ...others: string[]) => {
  await reserveItem(db, organizer, itemId);
  const { poolId } = (await guestListView(db, organizer, listId))!.items.find((i) => i.id === itemId)!.reservation!;
  for (const o of others) await joinPool(db, o, poolId);
};
const changes = async (who: string) =>
  (await activityFeed(db, who)).filter((e) => e.type === "wish_changed").map((e) => e.itemName);
const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof UserError ? e.message : e),
  );

beforeAll(async () => {
  await resetTestDb(urls.migrator);
}, 120_000);

afterAll(async () => {
  await appPool.end();
  await admin.end();
});

describe("editing a wish", () => {
  it("changes what everyone sees and keeps the order", async () => {
    const gita = await person("Gita");
    const { owner, listId } = await family("Order", gita);
    const first = await wish(owner, listId, { name: "Tent" });
    await wish(owner, listId, { name: "Lamp" });
    await updateItem(db, owner, first, {
      name: "  Big tent ",
      url: "https://shop.example/tent",
      price: "149,9",
      description: "green",
    });
    const changed = { name: "Big tent", url: "https://shop.example/tent", price: "149.90", description: "green" };
    expect((await items(owner, listId)).map((i) => i.name)).toEqual(["Big tent", "Lamp"]);
    expect((await items(owner, listId))[0]).toMatchObject(changed);
    expect((await guestListView(db, gita, listId))!.items[0]).toMatchObject(changed);
  });

  it("empties what was left empty and refuses what is not valid", async () => {
    const { owner, listId } = await family("Valid");
    const id = await wish(owner, listId, { name: "Pan", url: "https://shop.example/pan", price: "20" });
    const edit = (input: Record<string, string>) => failure(updateItem(db, owner, id, { name: "Pan", ...input }));
    expect(await edit({ name: " " })).toBe("Give the item a name.");
    expect(await edit({ price: "about 20" })).toBe("Write the price as a number, for example 89.90.");
    expect(await edit({ url: "javascript:alert(1)" })).toBe("Write the link as a full address, starting with https://.");
    expect((await items(owner, listId))[0]).toMatchObject({ url: "https://shop.example/pan", price: "20.00" });
    expect(await edit({ url: "", price: "", description: "" })).toBeNull();
    expect((await items(owner, listId))[0]).toMatchObject({ url: null, price: null, description: null });
  });

  it("keeps a long note whole, although a form sends its line breaks as two characters", async () => {
    const { owner, listId } = await family("Long");
    const id = await wish(owner, listId, { name: "Desk" });
    const note = `${"line of the note\n".repeat(20)}${"x".repeat(1000 - 20 * 17)}`; // 1000, as the browser counts
    await updateItem(db, owner, id, { name: "Desk", description: note.replaceAll("\n", "\r\n") });
    expect((await items(owner, listId))[0].description).toBe(note);
  });

  it("saving again does not shorten a link that grew when it was encoded", async () => {
    const { owner, listId } = await family("Encoded");
    const id = await wish(owner, listId, { name: "Map", url: `https://shop.example/${"č".repeat(400)}` });
    const [{ url }] = await items(owner, listId);
    expect(url!.length).toBeGreaterThan(2000);
    await updateItem(db, owner, id, { name: "Map", url: url!, price: "5" });
    expect((await items(owner, listId))[0].url).toBe(url);
  });

  it("is for the owner only, and not once the wish was received", async () => {
    const gus = await person("Gus");
    const { owner, listId } = await family("Rights", gus);
    const id = await wish(owner, listId, { name: "Kite" });
    for (const who of [gus, await person("Stranger")])
      expect(await failure(updateItem(db, who, id, { name: "Mine" }))).toBe("That is no longer there.");
    await markItemReceived(db, owner, id);
    expect(await failure(updateItem(db, owner, id, { name: "Other" }))).toBe("That is no longer there.");
    expect((await ownerListView(db, owner, listId))!.received[0].name).toBe("Kite");
  });
});

describe("news about an edited wish", () => {
  it("reaches the gift members once, for name, price or link, and nobody else", async () => {
    const [ann, bo, cy] = [await person("Ann"), await person("Bo"), await person("Cy")];
    const { owner, listId } = await family("News", ann, bo, cy);
    const id = await wish(owner, listId, { name: "Bike", price: "100" });
    await gift(listId, id, ann, bo);

    await updateItem(db, owner, id, { name: "Bike", price: "100", description: "red one" });
    expect(await changes(ann)).toEqual([]);

    await updateItem(db, owner, id, { name: "Bike", price: "120", description: "red one" });
    expect(await changes(ann)).toEqual(["Bike"]);
    await updateItem(db, owner, id, { name: "Road bike", price: "120" });
    await updateItem(db, owner, id, { name: "Road bike", price: "120", url: "https://shop.example/road" });
    expect(await changes(ann)).toEqual(["Road bike"]);
    expect(await changes(bo)).toEqual(["Road bike"]);
    expect(await changes(cy)).toEqual([]);
    expect(await changes(owner)).toEqual([]);
  });

  it("keeps two wishes of the same name apart", async () => {
    const di = await person("Di");
    const { owner, listId } = await family("Twins", di);
    const one = await wish(owner, listId, { name: "Sock" });
    const two = await wish(owner, listId, { name: "Sock" });
    for (const id of [one, two]) {
      await gift(listId, id, di);
      await updateItem(db, owner, id, { name: "Sock", price: "5" });
    }
    expect(await changes(di)).toEqual(["Sock", "Sock"]);
  });

  it("leaves nothing for an account that is being erased", async () => {
    const [fay, eve] = [await person("Fay"), await person("Eve")];
    const { owner, listId } = await family("Race", fay, eve);
    const id = await wish(owner, listId, { name: "Flute" });
    await gift(listId, id, fay, eve);

    const erasing = await appPool.connect();
    await erasing.query("begin");
    await erasing.query("select set_config('app.current_user_id', $1, true)", [eve]);
    await erasing.query("select erase_my_account()");
    // still sees Eve in the gift
    const editing = updateItem(db, owner, id, { name: "Flute", price: "9" });
    await new Promise((r) => setTimeout(r, 200));
    await erasing.query("commit");
    erasing.release();
    await editing;
    expect((await admin.query("select 1 from notices where user_id = $1", [eve])).rows).toEqual([]);
    expect(await changes(fay)).toEqual(["Flute"]);
  });
});

describe("editing a list", () => {
  it("changes title and description, for the owner only", async () => {
    const hal = await person("Hal");
    const { owner, listId } = await family("Old title", hal);
    await updateList(db, owner, listId, { title: " New title ", description: "for May" });
    const list = { id: listId, title: "New title", description: "for May", eventDate: null };
    expect((await ownerListView(db, owner, listId))!.list).toEqual(list);
    expect((await guestListView(db, hal, listId))!.list).toMatchObject(list);
    expect(await failure(updateList(db, owner, listId, { title: "  " }))).toBe("Give the list a title.");
    expect(await failure(updateList(db, hal, listId, { title: "Hal's" }))).toBe("That is no longer there.");
    await updateList(db, owner, listId, { title: "New title", description: "" });
    expect((await ownerListView(db, owner, listId))!.list).toEqual({ ...list, description: null });
  });
});
