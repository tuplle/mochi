/**
 * Integration tests for the application services against the real `mochi_test`
 * database: the owner/guest split at the query layer, sharing by link,
 * reserving, pools, and the received-gift flow.
 */
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/lib/db/client";
import {
  UserError,
  acceptShare,
  addItem,
  cleanPrice,
  cleanUrl,
  createList,
  createShareLink,
  decideJoinRequest,
  guestListView,
  joinPool,
  leaveList,
  leavePool,
  listMyLists,
  listRole,
  markItemReceived,
  ownerListView,
  joinedListByToken,
  publicListByToken,
  removeItem,
  reserveItem,
  revokeShareLink,
  setJoinMode,
  transferOrganizer,
} from "../../src/lib/services/wishlist";
import { exportAccount } from "../../src/lib/services/account";
import { activityFeed } from "../../src/lib/services/activity";
import { resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const { db, pool: appPool } = createDb(urls.app);
const admin = new Pool({ connectionString: urls.migrator });
const authPool = new Pool({ connectionString: urls.auth });

const user = {
  owner: randomUUID(),
  anna: randomUUID(), // reserves, organizes
  ben: randomUUID(), // joins
  cleo: randomUUID(), // requests to join
  outsider: randomUUID(),
};
const names: Record<keyof typeof user, string> = {
  owner: "Olga Owner",
  anna: "Anna Guest",
  ben: "Ben Guest",
  cleo: "Cleo Guest",
  outsider: "Otto Outsider",
};

let listId: string;
let token: string;
let ids: { bike: string; book: string };

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  return null;
};

beforeAll(async () => {
  await resetTestDb(urls.migrator);
  for (const key of Object.keys(user) as (keyof typeof user)[]) {
    await admin.query("insert into users (id, email, email_verified, display_name) values ($1,$2,true,$3)", [
      user[key],
      `${key}@example.test`,
      names[key],
    ]);
  }
}, 120_000);

afterAll(async () => {
  await appPool.end();
  await admin.end();
  await authPool.end();
});

describe("input cleaning", () => {
  it("accepts only http(s) URLs and plain prices", () => {
    expect(cleanUrl("https://shop.example/bike?x=1")).toBe("https://shop.example/bike?x=1");
    expect(cleanUrl("javascript:alert(1)")).toBeNull();
    expect(cleanUrl("data:text/html,<script>")).toBeNull();
    expect(cleanUrl("not a url")).toBeNull();
    expect(cleanPrice("199,90")).toBe("199.90");
    expect(cleanPrice("12")).toBe("12");
    expect(cleanPrice("-5")).toBeNull();
    expect(cleanPrice("1e9")).toBeNull();
  });
});

describe("lists and items", () => {
  it("creates a list and lists it for its owner only", async () => {
    expect(await failure(createList(db, user.owner, { title: "   " }))).toBeInstanceOf(UserError);
    listId = await createList(db, user.owner, { title: "Birthday 2027", description: "things I like" });
    expect(await listMyLists(db, user.owner)).toEqual([
      {
        id: listId,
        title: "Birthday 2027",
        description: "things I like",
        eventDate: null,
        isOwner: true,
        wishCount: 0,
        joinedCount: 0,
        ownerName: null,
      },
    ]);
    expect(await listMyLists(db, user.outsider)).toEqual([]);
    expect(await listRole(db, user.owner, listId)).toBe("owner");
    expect(await listRole(db, user.outsider, listId)).toBeNull();
  });

  it("adds items; hostile URLs are dropped, only the owner may add", async () => {
    await addItem(db, user.owner, listId, { name: "Bike", url: "https://shop.example/bike", price: "299,00" });
    await addItem(db, user.owner, listId, { name: "Book", url: "javascript:alert(1)" });
    expect(await failure(addItem(db, user.owner, listId, { name: " " }))).toBeInstanceOf(UserError);
    expect(await failure(addItem(db, user.outsider, listId, { name: "Sneaky" }))).toBeInstanceOf(UserError);

    const view = await ownerListView(db, user.owner, listId);
    expect(view!.items.map((i) => [i.name, i.url, i.price])).toEqual([
      ["Bike", "https://shop.example/bike", "299.00"],
      ["Book", null, null],
    ]);
    ids = { bike: view!.items[0].id, book: view!.items[1].id };
    expect(await ownerListView(db, user.outsider, listId)).toBeNull();
  });
});

describe("sharing by link", () => {
  it("an anonymous visitor sees the list and how many wishes it has, not which", async () => {
    token = await createShareLink(db, user.owner, listId);
    expect(token.length).toBeGreaterThanOrEqual(43); // 256 bits, base64url

    const view = await publicListByToken(db, token);
    expect(view).toMatchObject({ title: "Birthday 2027", ownerName: "Olga Owner" });
    expect(view!.wishCount).toBe(2);
    // the whole answer: it goes into the page as it is
    expect(Object.keys(view!).sort()).toEqual(["description", "eventDate", "invitation", "ownerName", "title", "wishCount"]);
    expect(await publicListByToken(db, "nope")).toBeNull();
    expect(await publicListByToken(db, "x".repeat(500))).toBeNull();
  });

  it("guests join through the reusable link and get their own view", async () => {
    for (const g of [user.anna, user.ben, user.cleo]) {
      expect(await acceptShare(db, g, token)).toBe(listId);
      expect(await listRole(db, g, listId)).toBe("guest");
    }
    expect(await failure(acceptShare(db, user.owner, token))).toMatchObject({ message: "This is your own list." });
    expect(await failure(acceptShare(db, user.outsider, "bogus"))).toMatchObject({ message: "This link is not valid any more." });

    // the same link takes a member to the list; nobody else, the owner sees what a visitor would
    expect(await joinedListByToken(db, user.anna, token)).toBe(listId);
    expect(await joinedListByToken(db, user.outsider, token)).toBeNull();
    expect(await joinedListByToken(db, user.owner, token)).toBeNull();

    // the two views are exclusive: a guest has no owner view, the owner has no guest view
    expect(await ownerListView(db, user.anna, listId)).toBeNull();
    expect(await guestListView(db, user.owner, listId)).toBeNull();
    expect((await guestListView(db, user.anna, listId))!.list.ownerName).toBe("Olga Owner");
    expect((await listMyLists(db, user.anna))[0].isOwner).toBe(false);
  });
});

describe("owner blindness in the services", () => {
  it("reserving and pool activity change nothing the owner can see", async () => {
    const before = JSON.stringify(await ownerListView(db, user.owner, listId));
    const listsBefore = JSON.stringify(await listMyLists(db, user.owner));

    await reserveItem(db, user.anna, ids.bike);
    const g = await guestListView(db, user.ben, listId);
    const poolId = g!.items[0].reservation!.poolId;
    await joinPool(db, user.ben, poolId);
    await leavePool(db, user.ben, poolId);

    expect(JSON.stringify(await ownerListView(db, user.owner, listId))).toBe(before);
    expect(JSON.stringify(await listMyLists(db, user.owner))).toBe(listsBefore);
    // "canReserve" is the share-link setting the owner manages, not reservation data
    expect(before).not.toMatch(/reservation|pool|organizer|contribut|member/i);
  });

  it("the owner cannot reserve or join on their own list", async () => {
    expect(await failure(reserveItem(db, user.owner, ids.book))).toMatchObject({ message: "You are not allowed to do that." });
  });
});

describe("reserving and pools (guest view)", () => {
  it("the reserver is the organizer with the whole pool; others see only that it is reserved", async () => {
    const anna = (await guestListView(db, user.anna, listId))!.items[0].reservation!;
    expect(anna).toMatchObject({ role: "organizer", joinMode: "open" });
    expect(anna.members).toEqual([{ userId: user.anna, name: "Anna Guest", share: 100, amount: "299.00", isOrganizer: true }]);

    const ben = (await guestListView(db, user.ben, listId))!.items[0].reservation!;
    expect(ben).toMatchObject({ role: null, members: null, requests: [] }); // no member names or shares for non-members
    expect((await guestListView(db, user.ben, listId))!.items[1].reservation).toBeNull(); // the book is still available
  });

  it("an item can only be reserved once", async () => {
    expect(await failure(reserveItem(db, user.ben, ids.bike))).toMatchObject({ message: "Someone has just reserved this item." });
  });

  it("a wish the owner removed meanwhile is refused with a message that says so", async () => {
    await addItem(db, user.owner, listId, { name: "Gone" });
    const gone = (await ownerListView(db, user.owner, listId))!.items.find((i) => i.name === "Gone")!.id;
    await removeItem(db, user.owner, gone);
    expect(await failure(reserveItem(db, user.ben, gone))).toMatchObject({ message: "This wish is no longer on the list." });
  });

  it("an open pool: joining splits equally, members see everyone", async () => {
    const poolId = (await guestListView(db, user.ben, listId))!.items[0].reservation!.poolId;
    expect(await joinPool(db, user.ben, poolId)).toBe("joined");
    const members = (await guestListView(db, user.ben, listId))!.items[0].reservation!.members!;
    expect(members.map((m) => [m.name, m.share, m.amount, m.isOrganizer])).toEqual([
      ["Anna Guest", 50, "149.50", true],
      ["Ben Guest", 50, "149.50", false],
    ]);
    expect((await guestListView(db, user.ben, listId))!.items[0].reservation!.role).toBe("member");
    await expect(joinPool(db, user.ben, randomUUID())).rejects.toThrow("This gift is no longer available.");
  });

  it("an approval-required pool: request, approve, then join", async () => {
    const poolId = (await guestListView(db, user.anna, listId))!.items[0].reservation!.poolId;
    await setJoinMode(db, user.anna, poolId, "approval_required");

    expect(await joinPool(db, user.cleo, poolId)).toBe("requested");
    expect((await guestListView(db, user.cleo, listId))!.items[0].reservation).toMatchObject({ hasPendingRequest: true, role: null });

    const requests = (await guestListView(db, user.anna, listId))!.items[0].reservation!.requests;
    expect(requests.map((r) => r.name)).toEqual(["Cleo Guest"]);
    expect((await guestListView(db, user.ben, listId))!.items[0].reservation!.requests).toEqual([]); // organizer only

    await decideJoinRequest(db, user.anna, requests[0].id, true);
    expect((await guestListView(db, user.cleo, listId))!.items[0].reservation).toMatchObject({ hasApprovedRequest: true });
    expect(await joinPool(db, user.cleo, poolId)).toBe("joined");
    const members = (await guestListView(db, user.cleo, listId))!.items[0].reservation!.members!;
    expect(members.map((m) => m.share)).toEqual([33.34, 33.33, 33.33]);
  });

  it("the rest of the percent and of the price goes to whoever organizes", async () => {
    const poolId = (await guestListView(db, user.anna, listId))!.items[0].reservation!.poolId;
    const split = async (as: string) =>
      (await guestListView(db, as, listId))!.items[0].reservation!.members!.map((m) => [m.name, m.share, m.amount]);
    expect(await split(user.cleo)).toEqual([
      ["Anna Guest", 33.34, "99.70"],
      ["Ben Guest", 33.33, "99.65"],
      ["Cleo Guest", 33.33, "99.65"],
    ]);

    await transferOrganizer(db, user.anna, poolId, user.ben);
    expect(await split(user.cleo)).toEqual([
      ["Ben Guest", 33.34, "99.70"],
      ["Anna Guest", 33.33, "99.65"],
      ["Cleo Guest", 33.33, "99.65"],
    ]);
    await transferOrganizer(db, user.ben, poolId, user.anna);
  });

  it("the organizer cannot leave while others remain; a member can", async () => {
    const poolId = (await guestListView(db, user.anna, listId))!.items[0].reservation!.poolId;
    expect(await failure(leavePool(db, user.anna, poolId))).toMatchObject({ message: "transfer the organizer role first" });
    await leavePool(db, user.cleo, poolId);
    expect((await guestListView(db, user.anna, listId))!.items[0].reservation!.members!.map((m) => m.share)).toEqual([50, 50]);
  });
});

describe("received gifts", () => {
  it("clears the item, tells the owner who contributed, and hides it from guests", async () => {
    const gift = await markItemReceived(db, user.owner, ids.bike);
    expect(Object.keys(gift).sort()).toEqual(["contributors", "itemId", "name"]);

    const owner = await ownerListView(db, user.owner, listId);
    expect(owner!.items.map((i) => i.name)).toEqual(["Book"]);
    expect(owner!.received).toMatchObject([{ id: ids.bike, name: "Bike", contributors: ["Anna Guest", "Ben Guest"] }]);
    // names only, in every place the owner can look: no share and no amount (299.00 / 2)
    expect(Object.keys(owner!.received[0]).sort()).toEqual(["clearedAt", "contributors", "icon", "id", "name"]);
    const everything = JSON.stringify([
      gift,
      owner,
      await activityFeed(db, user.owner),
      await exportAccount(db, authPool, user.owner),
    ]);
    // feed entries always have a `share` field; the owner's must be empty
    expect(everything).not.toMatch(/sharePercent|"share":(?!null)|amount|percent|149\.5/);

    const guest = await guestListView(db, user.ben, listId);
    expect(guest!.items.map((i) => i.name)).toEqual(["Book"]);
    expect(guest!.finished[0].members.map((m) => [m.name, m.share, m.amount])).toEqual([
      ["Anna Guest", 50, "149.50"],
      ["Ben Guest", 50, "149.50"],
    ]);
    expect(await failure(markItemReceived(db, user.anna, ids.book))).toBeInstanceOf(UserError);
  });
});

describe("list summaries", () => {
  it("a guest's summary names the owner and counts the open wishes", async () => {
    const [mine] = await listMyLists(db, user.owner);
    const [theirs] = await listMyLists(db, user.anna);
    const open = (await ownerListView(db, user.owner, listId))!.items.length;
    expect(theirs).toMatchObject({ isOwner: false, ownerName: "Olga Owner", joinedCount: null, wishCount: open });
    // the bike was received above and is not counted any more
    expect(mine).toMatchObject({ isOwner: true, ownerName: null, joinedCount: 3, wishCount: open });
    expect(open).toBe(1);

    await markItemReceived(db, user.owner, ids.book);
    expect((await listMyLists(db, user.anna))[0].wishCount).toBe(0);
  });
});

describe("leaving and revoking", () => {
  it("a guest leaves the list; a revoked link stops working but members stay", async () => {
    await leaveList(db, user.cleo, listId);
    expect(await listRole(db, user.cleo, listId)).toBeNull();

    const links = (await ownerListView(db, user.owner, listId))!.links;
    expect(links).toMatchObject([{ token, status: "pending", canReserve: true }]);
    await revokeShareLink(db, user.owner, links[0].id);
    expect(await publicListByToken(db, token)).toBeNull();
    expect(await failure(acceptShare(db, user.outsider, token))).toBeInstanceOf(UserError);
    expect(await listRole(db, user.ben, listId)).toBe("guest");
  });
});
