/**
 * The form-command dispatcher: every command reaches its service with the right
 * form fields, and only `UserError`s and malformed ids turn into messages.
 */
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCommand, type CommandResult } from "../../src/lib/commands";
import { createDb, type Db } from "../../src/lib/db/client";
import type { MailMessage } from "../../src/lib/mail";
import { acceptShare, guestListView, listMyLists, ownerListView } from "../../src/lib/services/wishlist";
import { resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const { db, pool: appPool } = createDb(urls.app);
const admin = new Pool({ connectionString: urls.migrator });

const owner = randomUUID();
const anna = randomUUID();
const ben = randomUUID();
let listId: string;

const sent: MailMessage[] = [];
const mailing = { send: async (m: MailMessage) => void sent.push(m), origin: "https://mochi.example" };

const run = (who: string, form: Record<string, unknown>) => runCommand(db, who, form, mailing);
const ok = async (who: string, form: Record<string, unknown>) => {
  const result = await run(who, form);
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
  return result as Extract<CommandResult, { ok: true }>;
};
const refused = async (who: string, form: Record<string, unknown>) => {
  const result = await run(who, form);
  expect(result.ok, JSON.stringify(result)).toBe(false);
  return (result as Extract<CommandResult, { ok: false }>).message;
};
const ownerView = async () => (await ownerListView(db, owner, listId))!;
const guestView = async (who: string) => (await guestListView(db, who, listId))!;
const wish = async (who: string, name: string) => (await guestView(who)).items.find((i) => i.name === name)!;
const join = async (who: string) => acceptShare(db, who, (await ownerView()).links[0].token);

beforeAll(async () => {
  await resetTestDb(urls.migrator);
  for (const [id, name] of [
    [owner, "Olga"],
    [anna, "Anna"],
    [ben, "Ben"],
  ])
    await admin.query("insert into users (id, email, email_verified, display_name) values ($1,$2,true,$3)", [
      id,
      `${name.toLowerCase()}@example.test`,
      name,
    ]);
}, 120_000);

afterAll(async () => {
  await appPool.end();
  await admin.end();
});

// the tests build on each other: one list from its creation to its deletion
describe("commands", () => {
  it("createList sends the owner to the new list", async () => {
    const result = await ok(owner, {
      cmd: "createList",
      title: "Birthday",
      description: "Forty",
      eventDate: "2027-05-01",
    });
    listId = result.redirectTo!.match(/^\/lists\/([0-9a-f-]{36})\/$/)![1];
    expect((await ownerView()).list).toMatchObject({
      title: "Birthday",
      description: "Forty",
      eventDate: "2027-05-01",
    });
  });

  it("editList saves every field of the list", async () => {
    const form = { cmd: "editList", listId, title: "Party", description: "Big", eventDate: "2027-06-02" };
    expect(await ok(owner, form)).toEqual({ ok: true, message: "List saved." });
    expect((await ownerView()).list).toMatchObject({ title: "Party", description: "Big", eventDate: "2027-06-02" });
  });

  it("addItem, editItem and removeItem work on the wish", async () => {
    expect(await ok(owner, { cmd: "addItem", listId, name: "Bike", price: "600" })).toEqual({ ok: true });
    await ok(owner, { cmd: "addItem", listId, name: "Book" });
    await ok(owner, { cmd: "addItem", listId, name: "Sock" });
    const itemId = (await ownerView()).items.find((i) => i.name === "Book")!.id;
    expect(await ok(owner, { cmd: "editItem", itemId, name: "Atlas" })).toEqual({ ok: true, message: "Wish saved." });
    const sock = (await ownerView()).items.find((i) => i.name === "Sock")!.id;
    expect(await ok(owner, { cmd: "removeItem", itemId: sock })).toEqual({ ok: true, message: "Wish removed." });
    expect((await ownerView()).items.map((i) => i.name).sort()).toEqual(["Atlas", "Bike"]);
  });

  it("createLink and revokeLink manage the share links", async () => {
    expect(await ok(owner, { cmd: "createLink", listId })).toEqual({ ok: true });
    await ok(owner, { cmd: "createLink", listId });
    const linkId = (await ownerView()).links[1].id;
    expect(await ok(owner, { cmd: "revokeLink", linkId })).toEqual({ ok: true, message: "The link no longer works." });
    expect((await ownerView()).links.map((l) => l.status)).toEqual(["pending", "revoked"]);
  });

  it("invite sends the e-mail, and is unknown without a way to send one", async () => {
    const form = { cmd: "invite", listId, email: "cleo@example.test" };
    expect(await ok(owner, form)).toEqual({ ok: true, message: "Invitation sent." });
    expect(sent.map((m) => m.to)).toEqual(["cleo@example.test"]);
    expect(await runCommand(db, owner, form)).toEqual({ ok: false, message: "Unknown action." });
    expect(sent).toHaveLength(1);
  });

  it("reserve, joinMode, joinPool and decide run a gift with approval", async () => {
    await join(anna);
    await join(ben);
    const itemId = (await wish(anna, "Bike")).id;
    expect(await ok(anna, { cmd: "reserve", itemId })).toEqual({
      ok: true,
      message: "Reserved. You are organizing this gift.",
    });
    const poolId = (await wish(anna, "Bike")).reservation!.poolId;

    expect(await ok(anna, { cmd: "joinMode", poolId, mode: "approval_required" })).toEqual({ ok: true });
    expect((await wish(anna, "Bike")).reservation!.joinMode).toBe("approval_required");
    await ok(anna, { cmd: "joinMode", poolId, mode: "open" });
    expect((await wish(anna, "Bike")).reservation!.joinMode).toBe("open");
    await ok(anna, { cmd: "joinMode", poolId, mode: "approval_required" });

    expect(await ok(ben, { cmd: "joinPool", poolId })).toEqual({ ok: true, message: "Request sent to the organizer." });
    let requestId = (await wish(anna, "Bike")).reservation!.requests[0].id;
    // anything but "approve" declines
    expect(await ok(anna, { cmd: "decide", requestId, decision: "no" })).toEqual({ ok: true });
    expect((await wish(ben, "Bike")).reservation!.hasDeclinedRequest).toBe(true);

    await admin.query("delete from join_requests");
    await ok(ben, { cmd: "joinPool", poolId });
    requestId = (await wish(anna, "Bike")).reservation!.requests[0].id;
    await ok(anna, { cmd: "decide", requestId, decision: "approve" });
    expect((await wish(ben, "Bike")).reservation!.hasApprovedRequest).toBe(true);
    expect(await ok(ben, { cmd: "joinPool", poolId })).toEqual({ ok: true, message: "You joined the gift." });
  });

  it("transfer and leavePool hand the gift over and leave it", async () => {
    const poolId = (await wish(anna, "Bike")).reservation!.poolId;
    expect(await ok(anna, { cmd: "transfer", poolId, userId: ben })).toEqual({
      ok: true,
      message: "You handed the gift over to a new organizer.",
    });
    expect((await wish(ben, "Bike")).reservation!.role).toBe("organizer");
    expect(await ok(anna, { cmd: "leavePool", poolId })).toEqual({ ok: true, message: "You left the gift." });
    expect((await wish(anna, "Bike")).reservation!.role).toBeNull();
  });

  it("receive returns who gave the gift", async () => {
    const itemId = (await ownerView()).items.find((i) => i.name === "Bike")!.id;
    expect(await ok(owner, { cmd: "receive", itemId })).toEqual({
      ok: true,
      message: "Marked as received.",
      received: expect.objectContaining({ contributors: ["Ben"] }),
    });
  });

  it("leaveList and removeMember end the membership", async () => {
    expect(await ok(anna, { cmd: "leaveList", listId })).toEqual({ ok: true, redirectTo: "/" });
    expect(await listMyLists(db, anna)).toEqual([]);
    expect(await ok(owner, { cmd: "removeMember", listId, userId: ben })).toEqual({
      ok: true,
      message: "Removed from the list.",
    });
    expect((await ownerView()).people).toEqual([]);
  });

  it("says so when an organizer command changes nothing", async () => {
    expect(await refused(anna, { cmd: "joinMode", poolId: randomUUID(), mode: "open" })).toBe(
      "Nothing changed. The gift may have a new organizer, or somebody has left.",
    );
  });

  it("turns refusals into messages", async () => {
    expect(await refused(owner, { cmd: "nonsense" })).toBe("Unknown action.");
    expect(await refused(owner, {})).toBe("Unknown action.");
    expect(await refused(owner, { cmd: ["deleteList"], listId })).toBe("Unknown action.");
    expect(await refused(anna, { cmd: "joinMode", poolId: randomUUID(), mode: "closed" })).toBe(
      "That is not a valid choice.",
    );
    expect(await refused(owner, { cmd: "removeItem", itemId: "not-a-uuid" })).toBe("That item does not exist.");
    // a missing field is a malformed id too, never a server fault
    expect(await refused(owner, { cmd: "removeItem" })).toBe("That item does not exist.");
    const atlas = (await ownerView()).items[0].id;
    expect(await refused(owner, { cmd: "reserve", itemId: atlas })).toBe("You are not allowed to do that.");
  });

  it("rethrows anything unexpected", async () => {
    const broken = { transaction: () => Promise.reject(new Error("database is down")) } as unknown as Db;
    await expect(runCommand(broken, owner, { cmd: "removeItem", itemId: randomUUID() })).rejects.toThrow(
      "database is down",
    );
  });

  it("deleteList removes the list and goes home", async () => {
    expect(await ok(owner, { cmd: "deleteList", listId })).toEqual({ ok: true, redirectTo: "/" });
    expect(await ownerListView(db, owner, listId)).toBeNull();
    expect(await refused(owner, { cmd: "deleteList", listId })).toBe("That is no longer there.");
  });
});
