/** Personal notices, deleting a list, erasing an account and exporting it. */
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/lib/db/client";
import { withUserContext } from "../../src/lib/db/context";
import { sendNoticeMails } from "../../src/lib/notice-mail";
import { eraseAccount, exportAccount } from "../../src/lib/services/account";
import { activityFeed } from "../../src/lib/services/activity";
import {
  acceptShare,
  addItem,
  createList,
  createShareLink,
  decideJoinRequest,
  deleteList,
  guestListView,
  joinPool,
  leaveList,
  listRole,
  markItemReceived,
  ownerListView,
  removeItem,
  removeMember,
  reserveItem,
  setJoinMode,
} from "../../src/lib/services/wishlist";
import { pgResult, resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const { db, pool: appPool } = createDb(urls.app);
const authPool = new Pool({ connectionString: urls.auth });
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
const emailOf = async (id: string) => (await admin.query("select email from users where id = $1", [id])).rows[0].email as string;
const passkey = (userId: string) =>
  admin.query(
    "insert into passkeys (public_key, user_id, credential_id, counter, device_type, backed_up) values ('key',$1,$2,0,'multiDevice',true)",
    [userId, randomUUID()],
  );
/** A list of a new owner with the given people on it. */
const family = async (title: string, ...guests: string[]) => {
  const owner = await person(`${title} owner`);
  const listId = await createList(db, owner, { title });
  const token = await createShareLink(db, owner, listId);
  for (const g of guests) await acceptShare(db, g, token);
  return { owner, listId, token };
};
const wish = async (owner: string, listId: string, name: string) => {
  await addItem(db, owner, listId, { name });
  return (await ownerListView(db, owner, listId))!.items.find((i) => i.name === name)!.id;
};
const reservation = async (who: string, listId: string, itemId: string) =>
  (await guestListView(db, who, listId))!.items.find((i) => i.id === itemId)!.reservation!;
/** A gift organized by the first person, joined by the others. */
const gift = async (listId: string, itemId: string, organizer: string, ...others: string[]) => {
  await reserveItem(db, organizer, itemId);
  const { poolId } = await reservation(organizer, listId, itemId);
  for (const o of others) await joinPool(db, o, poolId);
  return poolId;
};
/** Notices as short lines, oldest first. */
const notices = async (who: string) =>
  (await activityFeed(db, who))
    .filter((e) => ["join_requested", "join_approved", "join_declined", "wish_removed", "list_deleted"].includes(e.type))
    .map((e) => [e.type, e.actorName, e.itemName, e.share].map((v) => v ?? "-").join(" "))
    .reverse();
const mails: { to: string; subject: string; text: string }[] = [];
const mail = async () => {
  mails.length = 0;
  await sendNoticeMails(authPool, async (m) => void mails.push(m));
  return mails;
};

let anna: string;
let ben: string;
let cleo: string;

beforeAll(async () => {
  await resetTestDb(urls.migrator);
  anna = await person("Anna");
  ben = await person("Ben");
  cleo = await person("Cleo");
}, 120_000);

afterAll(async () => {
  await appPool.end();
  await authPool.end();
  await admin.end();
});

describe("join requests", () => {
  it("the organizer hears about the request and the asker about the answer", async () => {
    const { owner, listId } = await family("Requests", anna, ben, cleo);
    const id = await wish(owner, listId, "Kite");
    const poolId = await gift(listId, id, anna);
    await setJoinMode(db, anna, poolId, "approval_required");
    await joinPool(db, ben, poolId);
    await joinPool(db, cleo, poolId);
    const requests = (await reservation(anna, listId, id)).requests!;
    await decideJoinRequest(db, anna, requests.find((r) => r.userId === ben)!.id, true);
    await decideJoinRequest(db, anna, requests.find((r) => r.userId === cleo)!.id, false);

    expect(await notices(anna)).toEqual(["join_requested Ben Kite -", "join_requested Cleo Kite -"]);
    expect(await notices(ben)).toEqual(["join_approved Anna Kite -"]);
    expect(await notices(cleo)).toEqual(["join_declined Anna Kite -"]);
    expect(await notices(owner)).toEqual([]);
  });
});

describe("removing a reserved wish", () => {
  it("tells the members of the gift, not the owner and not by e-mail", async () => {
    const dan = await person("Dan");
    const eve = await person("Eve");
    const { owner, listId } = await family("Removal", dan, eve);
    const id = await wish(owner, listId, "Scooter");
    await gift(listId, id, dan, eve);
    await removeItem(db, owner, id);

    expect(await notices(dan)).toEqual(["wish_removed - Scooter 50"]);
    expect(await notices(eve)).toEqual(["wish_removed - Scooter 50"]);
    expect(await notices(owner)).toEqual([]);
    expect(await mail()).toEqual([]);
  });
});

describe("notices", () => {
  it("are private and disappear after 30 days", async () => {
    const fay = await person("Fay");
    const { owner, listId } = await family("Old", fay);
    const id = await wish(owner, listId, "Globe");
    await gift(listId, id, fay);
    await removeItem(db, owner, id);
    const seenBy = async (who: string) =>
      pgResult(await withUserContext(db, who, (tx) => tx.execute("select 1 from notices where user_id = '" + fay + "'" as never))).rows.length;
    expect(await seenBy(owner)).toBe(0);
    expect(await seenBy(fay)).toBe(1);

    await admin.query("update notices set created_at = now() - interval '31 days' where user_id = $1", [fay]);
    expect(await notices(fay)).toEqual([]);
    // the next notice sweeps the old ones away
    const again = await wish(owner, listId, "Atlas");
    await gift(listId, again, fay);
    await removeItem(db, owner, again);
    expect((await admin.query("select item_name from notices where user_id = $1", [fay])).rows).toEqual([{ item_name: "Atlas" }]);
  });
});

describe("deleting a list", () => {
  it("is the owner's alone", async () => {
    const gus = await person("Gus");
    const { listId } = await family("Not yours", gus);
    await expect(deleteList(db, gus, listId)).rejects.toThrow("That is no longer there.");
    expect(await listRole(db, gus, listId)).toBe("guest");
  });

  it("tells the members of running and finished gifts, in the feed and by e-mail", async () => {
    const hal = await person("Hal");
    const ida = await person("Ida");
    const { owner, listId } = await family("Gone", hal, ida);
    const running = await wish(owner, listId, "Canoe");
    const finished = await wish(owner, listId, "Paddle");
    await gift(listId, running, hal, ida);
    await gift(listId, finished, hal);
    await markItemReceived(db, owner, finished);

    await deleteList(db, owner, listId);

    expect((await notices(hal)).sort()).toEqual(["list_deleted - Canoe 50", "list_deleted - Paddle 100"]);
    expect(await notices(ida)).toEqual(["list_deleted - Canoe 50"]);
    expect(await notices(owner)).toEqual([]);
    expect((await admin.query("select 1 from list_items where list_id = $1", [listId])).rows).toEqual([]);

    const sent = await mail();
    expect(sent.map((m) => m.to).sort()).toEqual([await emailOf(hal), await emailOf(ida)].sort());
    const toHal = sent.find((m) => m.to.startsWith("hal-"))!;
    expect(toHal.subject).toContain("Gone");
    expect(toHal.text).toContain("Canoe (your share: 50%)");
    expect(toHal.text).toContain("Paddle (your share: 100%)");
    expect(await mail()).toEqual([]); // each notice is mailed once
  });
});

describe("erasing an account", () => {
  it("removes the person and hands their gifts on", async () => {
    const jan = await person("Jan");
    const kim = await person("Kim");
    const lee = await person("Lee");
    const janEmail = await emailOf(jan);
    // Jan's own list, with a gift of Kim's on it
    const own = await family("Jan's own", kim);
    await admin.query("update lists set owner_id = $1 where id = $2", [jan, own.listId]);
    const onOwn = await wish(jan, own.listId, "Drum");
    await gift(own.listId, onOwn, kim);
    // somebody else's list: Jan organizes one gift with Kim, holds one alone, and one is finished
    const other = await family("Other", jan, kim, lee);
    const shared = await wish(other.owner, other.listId, "Piano");
    const alone = await wish(other.owner, other.listId, "Flute");
    const done = await wish(other.owner, other.listId, "Harp");
    await gift(other.listId, shared, jan, kim);
    await gift(other.listId, alone, jan);
    await gift(other.listId, done, jan, lee);
    await markItemReceived(db, other.owner, done);
    await admin.query("insert into sessions (user_id, token, expires_at) values ($1,$2, now() + interval '1 day')", [jan, randomUUID()]);
    await admin.query("insert into accounts (user_id, provider_id, account_id) values ($1,'google',$2)", [jan, randomUUID()]);
    // the user row stays, so nothing cascades: a kept passkey would still sign the erased account in
    await passkey(jan);
    await admin.query("insert into list_shares (list_id, token, invited_email) values ($1,$2,$3)", [
      other.listId,
      randomUUID(),
      janEmail.toUpperCase(),
    ]);

    await eraseAccount(db, jan);

    const user = (await admin.query("select email, email_verified, display_name, image from users where id = $1", [jan])).rows[0];
    expect(user).toEqual({ email: `deleted-${jan}@deleted.invalid`, email_verified: false, display_name: "Deleted user", image: null });
    for (const table of ["sessions", "accounts", "passkeys", "list_shares", "join_requests", "notices"]) {
      expect((await admin.query(`select 1 from ${table} where user_id = $1`, [jan])).rows, table).toEqual([]);
    }
    expect((await admin.query("select 1 from list_shares where lower(invited_email) = lower($1)", [janEmail])).rows).toEqual([]);
    expect((await admin.query("select 1 from lists where owner_id = $1", [jan])).rows).toEqual([]);

    // Kim now organizes the shared gift alone, the solo one is free, the finished one stays
    expect(await reservation(kim, other.listId, shared)).toMatchObject({ role: "organizer" });
    expect((await reservation(kim, other.listId, shared)).members!.map((m) => m.share)).toEqual([100]);
    expect(await reservation(kim, other.listId, alone)).toBeNull();
    const harp = (await ownerListView(db, other.owner, other.listId))!.received.find((r) => r.id === done)!;
    expect(harp.contributors.sort()).toEqual(["Deleted user", "Lee"]);
    expect(await notices(kim)).toEqual(["list_deleted - Drum 100"]);
    expect((await mail()).map((m) => m.to)).toEqual([await emailOf(kim)]);
    expect((await activityFeed(db, kim)).filter((e) => e.type === "pool_left")).toHaveLength(1);

    const ownerFeed = (await activityFeed(db, other.owner)).map((e) => `${e.type} ${e.actorName}`);
    expect(ownerFeed).toContain("guest_left Deleted user");
    expect(ownerFeed.join()).not.toContain("Jan");
    const stored = await admin.query("select metadata::text as m from activity_events");
    expect(stored.rows.filter((r) => /"Jan"/.test(r.m))).toEqual([]);
  });

  it("nothing new is stored or mailed for an erased person", async () => {
    const pat = await person("Pat");
    const quin = await person("Quin");
    const { owner, listId } = await family("Later", pat, quin);
    const id = await wish(owner, listId, "Lute");
    await gift(listId, id, pat, quin);
    await markItemReceived(db, owner, id);
    await eraseAccount(db, pat);
    await mail();
    await deleteList(db, owner, listId);
    expect((await admin.query("select 1 from notices where user_id = $1", [pat])).rows).toEqual([]);
    expect((await mail()).map((m) => m.to)).toEqual([await emailOf(quin)]);
  });

  it("nor when the list is deleted at that very moment", async () => {
    const rae = await person("Rae");
    const { owner, listId } = await family("Racing", rae);
    const id = await wish(owner, listId, "Oboe");
    await gift(listId, id, rae);
    await markItemReceived(db, owner, id);
    // no membership row left, so nothing else makes the erasure wait for the deletion
    await leaveList(db, rae, listId);
    const deleting = await appPool.connect();
    await deleting.query("begin");
    await deleting.query("select set_config('app.current_user_id', $1, true)", [owner]);
    await deleting.query("delete from lists where id = $1", [listId]);
    const erasing = eraseAccount(db, rae);
    await new Promise((r) => setTimeout(r, 200));
    await deleting.query("commit");
    deleting.release();
    await erasing;
    expect((await admin.query("select 1 from notices where user_id = $1", [rae])).rows).toEqual([]);
  });

  it("forgets the pending sign-in links of the address", async () => {
    const id = await person("Sam");
    const email = await emailOf(id);
    const link = (to: string) =>
      admin.query("insert into verifications (identifier, value, expires_at) values ($1,$2, now() + interval '10 minutes')", [
        randomUUID(),
        JSON.stringify({ email: to }),
      ]);
    await link(email);
    await link(`not-${email}`);
    await eraseAccount(db, id);
    const left = await admin.query("select value from verifications");
    expect(left.rows.map((r) => r.value)).toEqual([JSON.stringify({ email: `not-${email}` })]);
  });

  it("the address can register again", async () => {
    const id = await person("Mo");
    const email = await emailOf(id);
    await eraseAccount(db, id);
    await expect(
      admin.query("insert into users (email, email_verified, display_name) values ($1,true,'Mo again')", [email]),
    ).resolves.toMatchObject({ rowCount: 1 });
  });

  it("forgets the language and the name card", async () => {
    const id = await person("Lina");
    await admin.query("update users set locale = 'sk', locale_chosen = true, name_card_closed = true where id = $1", [id]);
    await eraseAccount(db, id);
    expect(
      (await admin.query("select locale, locale_chosen, name_card_closed from users where id = $1", [id])).rows[0],
    ).toEqual({ locale: null, locale_chosen: false, name_card_closed: false });
  });

  it("the mail queue says in which language to write", async () => {
    const id = await person("Sona");
    await admin.query("update users set locale = 'sk' where id = $1", [id]);
    await admin.query(
      "insert into notices (user_id, kind, list_title, item_name) values ($1,'list_deleted','Meniny','Kniha')",
      [id],
    );
    const { rows } = await authPool.query("select * from take_notice_mails()");
    expect(rows.find((row) => row.list_title === "Meniny")).toMatchObject({ locale: "sk", item_name: "Kniha" });
  });

  it("nobody can erase without being signed in", async () => {
    await expect(withUserContext(db, null, (tx) => tx.execute("select erase_my_account()" as never))).rejects.toThrow();
  });

  it("the app role cannot read the mail queue", async () => {
    await expect(withUserContext(db, anna, (tx) => tx.execute("select * from take_notice_mails()" as never))).rejects.toMatchObject({
      cause: { code: "42501" },
    });
  });
});

describe("export", () => {
  it("has everything about me and nothing about gifts on my own lists", async () => {
    const nia = await person("Nia");
    const ola = await person("Ola");
    const mine = await family("Mine", ola);
    await admin.query("update lists set owner_id = $1 where id = $2", [nia, mine.listId]);
    const onMine = await wish(nia, mine.listId, "Secret-proof");
    await gift(mine.listId, onMine, ola);
    const theirs = await family("Theirs", nia);
    const onTheirs = await wish(theirs.owner, theirs.listId, "Easel");
    await gift(theirs.listId, onTheirs, nia);

    const data = await exportAccount(db, authPool, nia);

    expect(data.profile.email).toBe(await emailOf(nia));
    expect(data.lists.map((l) => l.title)).toEqual(["Mine"]);
    expect(data.lists[0].wishes.map((w) => w.name)).toEqual(["Secret-proof"]);
    expect(data.sharedWithMe).toEqual([{ title: "Theirs", joinedAt: expect.any(Date) }]);
    expect(data.activity.map((a) => [a.type, a.list, a.wish])).toEqual([
      ["item_added", "Mine", "Secret-proof"],
      ["guest_joined", "Theirs", null],
      ["item_reserved", "Theirs", "Easel"],
    ]);
    expect(data.gifts).toEqual([
      { list: "Theirs", wish: "Easel", status: "active", organizer: true, sharePercent: 100 },
    ]);
    const text = JSON.stringify(data);
    expect(text).not.toContain("Ola");
    expect(text).not.toMatch(new RegExp(`${ola}|${mine.token}`));
  });

  it("includes my share of a gift on a list I left, pictures, provider ids, requests and my received wishes", async () => {
    const tom = await person("Tom");
    const uma = await person("Uma");
    await admin.query("update users set image = 'https://img.example/tom.png' where id = $1", [tom]);
    await admin.query("insert into accounts (user_id, provider_id, account_id) values ($1,'github','gh-4711')", [tom]);
    const mine = await family("Toms", uma);
    await admin.query("update lists set owner_id = $1 where id = $2", [tom, mine.listId]);
    await addItem(db, tom, mine.listId, { name: "Stove", url: "https://shop.example/stove", price: "12,50" });
    await markItemReceived(db, tom, (await ownerListView(db, tom, mine.listId))!.items[0].id);

    const left = await family("Left", tom);
    const sled = await wish(left.owner, left.listId, "Sled");
    await gift(left.listId, sled, tom);
    await markItemReceived(db, left.owner, sled);
    await leaveList(db, tom, left.listId);

    const asked = await family("Asked", tom, uma);
    const net = await wish(asked.owner, asked.listId, "Net");
    const poolId = await gift(asked.listId, net, uma);
    await setJoinMode(db, uma, poolId, "approval_required");
    await joinPool(db, tom, poolId);
    await admin.query(
      "insert into sessions (user_id, token, expires_at, ip_address, user_agent) values ($1,$2,now() + interval '1 day','203.0.113.9','test browser')",
      [tom, randomUUID()],
    );
    await admin.query(
      "insert into notices (user_id, kind, list_title, item_name) values ($1,'item_removed','Asked','Oar')",
      [tom],
    );

    await passkey(tom);

    const data = await exportAccount(db, authPool, tom);
    expect(data.passkeys).toMatchObject([{ credential_id: expect.any(String), device_type: "multiDevice", backed_up: true }]);
    expect(Object.keys(data.passkeys[0])).not.toContain("public_key");
    expect(data.sessions).toMatchObject([{ ip_address: "203.0.113.9", user_agent: "test browser" }]);
    expect(data.notices).toMatchObject([{ kind: "item_removed", list: "Asked", wish: "Oar" }]);
    expect(data.profile.image).toBe("https://img.example/tom.png");
    expect(data.signInProviders).toMatchObject([{ provider_id: "github", account_id: "gh-4711" }]);
    expect(data.joinRequests).toMatchObject([{ list: "Asked", wish: "Net", status: "pending" }]);
    expect(data.lists[0].received).toMatchObject([{ name: "Stove", url: "https://shop.example/stove", price: "12.50" }]);
    // the list and the wish are no longer readable to someone who left, the share is
    expect(data.gifts).toEqual([{ list: null, wish: null, status: null, organizer: null, sharePercent: 100 }]);
  });

  // the release is recorded with the owner as its actor: it must stay out of their own download
  it("does not tell an owner that removing somebody freed a gift", async () => {
    const pia = await person("Pia");
    const rex = await person("Rex");
    const mine = await family("Pias", rex);
    await admin.query("update lists set owner_id = $1 where id = $2", [pia, mine.listId]);
    const kite = await wish(pia, mine.listId, "Kite");
    await gift(mine.listId, kite, rex);
    await removeMember(db, pia, mine.listId, rex);
    const recorded = await admin.query("select 1 from activity_events where actor_id = $1 and event_type = 'item_released'", [pia]);
    expect(recorded.rowCount).toBe(1);

    const data = await exportAccount(db, authPool, pia);
    expect(data.activity.map((a) => a.type)).toEqual(["item_added"]);
  });

  it("is refused for somebody who does not exist", async () => {
    await expect(exportAccount(db, authPool, randomUUID())).rejects.toThrow("That account does not exist.");
  });
});
