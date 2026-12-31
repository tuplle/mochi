/** The display name: its rules, who can change it, and where the new one shows up. */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/lib/db/client";
import { withUserContext } from "../../src/lib/db/context";
import { exportAccount, markNameCardClosed, saveLanguage, updateDisplayName } from "../../src/lib/services/account";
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
} from "../../src/lib/services/wishlist";
import { pgResult, resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const { db, pool: appPool } = createDb(urls.app);
const admin = new Pool({ connectionString: urls.migrator });
const authPool = new Pool({ connectionString: urls.auth });

let owner: string;
let anna: string;
let ben: string;
let listId: string;

const person = async (name: string) => {
  const id = randomUUID();
  await admin.query("insert into users (id, email, email_verified, display_name) values ($1,$2,true,$3)", [
    id,
    `${id}@example.test`,
    name,
  ]);
  return id;
};
const nameOf = async (id: string) =>
  (await admin.query("select display_name from users where id = $1", [id])).rows[0].display_name as string;

beforeAll(async () => {
  await resetTestDb(urls.migrator);
  owner = await person("Olga");
  anna = await person("Anna");
  ben = await person("Ben");
  listId = await createList(db, owner, { title: "Account" });
  const token = await createShareLink(db, owner, listId);
  await acceptShare(db, anna, token);
  await acceptShare(db, ben, token);
}, 120_000);

afterAll(async () => {
  await appPool.end();
  await authPool.end();
  await admin.end();
});

describe("name rules", () => {
  it("trims and collapses white space", async () => {
    await updateDisplayName(db, ben, "  Ben \t  the\n Elder  ");
    expect(await nameOf(ben)).toBe("Ben the Elder");
  });

  it("counts characters, not UTF-16 units", async () => {
    await updateDisplayName(db, ben, "🎁".repeat(60));
    expect(await nameOf(ben)).toBe("🎁".repeat(60));
    await expect(updateDisplayName(db, ben, "a".repeat(61))).rejects.toThrow("at most 60 characters");
  });

  it("takes a name of digits or of punctuation alone", async () => {
    for (const name of ["42", "!"]) {
      await updateDisplayName(db, ben, name);
      expect(await nameOf(ben)).toBe(name);
    }
    await updateDisplayName(db, ben, "Ben");
  });

  it.each([
    ["nothing", ""],
    ["only spaces", "   "],
    ["only invisible characters", "\u200B\u200B"],
    ["only Hangul fillers and blank Braille", "\u3164\u115F\uFFA0\u2800"],
    ["not a string", undefined],
  ])("refuses %s", async (_, name) => {
    await expect(updateDisplayName(db, ben, name)).rejects.toThrow("Enter your name.");
  });

  it.each(["\u0000", "\u0007", "\u200E", "\u200F", "\u202A", "\u202E", "\u2066", "\u2069", "\u061C"])(
    "refuses the control or bidi character %j",
    async (bad) => {
      await expect(updateDisplayName(db, ben, `Ben${bad}`)).rejects.toThrow(
        "The name contains characters that are not allowed.",
      );
    },
  );

  it("allows a name somebody else has", async () => {
    await updateDisplayName(db, ben, "Anna");
    expect(await nameOf(ben)).toBe("Anna");
    await updateDisplayName(db, ben, "Ben");
  });

  it("nobody can rename somebody else", async () => {
    const result = await withUserContext(db, ben, (tx) =>
      tx.execute(sql`update users set display_name = 'Hacked' where id = ${anna} returning id`),
    );
    expect(pgResult(result).rows).toEqual([]);
    expect(await nameOf(anna)).toBe("Anna");
  });
});

describe("where the new name shows up", () => {
  it("live for people and pools, as a snapshot in received gifts", async () => {
    await addItem(db, owner, listId, { name: "Bike" });
    const bike = (await ownerListView(db, owner, listId))!.items[0].id;
    await reserveItem(db, anna, bike);
    await joinPool(db, ben, (await guestListView(db, anna, listId))!.items[0].reservation!.poolId);

    await updateDisplayName(db, anna, "Zuzana");
    expect((await ownerListView(db, owner, listId))!.people.map((p) => p.name)).toContain("Zuzana");
    const pool = (await guestListView(db, ben, listId))!.items[0].reservation!;
    expect(pool.members!.map((m) => m.name)).toContain("Zuzana");

    await markItemReceived(db, owner, bike);
    await updateDisplayName(db, anna, "Anna");
    const received = (await ownerListView(db, owner, listId))!.received;
    expect(received[0].contributors).toEqual(["Ben", "Zuzana"]);
  });

  it("the received event remembers who is behind each name, the owner view does not get the ids", async () => {
    const event = await admin.query("select metadata from activity_events where event_type = 'item_received'");
    // same order as the names, so a deleted account can be replaced by "Deleted user"
    expect(event.rows[0].metadata).toEqual({ contributors: ["Ben", "Zuzana"], contributorIds: [ben, anna] });
    const received = JSON.stringify((await ownerListView(db, owner, listId))!.received);
    expect(received).not.toContain(anna);
    expect(received).not.toContain(ben);
  });
});

describe("language and name card", () => {
  it("are kept on the account and are part of the export", async () => {
    expect((await exportAccount(db, authPool, ben)).profile).toMatchObject({
      locale: null,
      locale_chosen: false,
      name_card_closed: false,
    });
    await saveLanguage(db, ben, "sk", true);
    await markNameCardClosed(db, ben);
    expect((await exportAccount(db, authPool, ben)).profile).toMatchObject({
      locale: "sk",
      locale_chosen: true,
      name_card_closed: true,
    });
  });
});
