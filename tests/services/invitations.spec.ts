/** Invitations by e-mail: who may accept, the daily limit, and what the owner sees. */
import { randomUUID } from "node:crypto";
import { withLocale } from "@qwik.dev/core";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDb } from "../../src/lib/db/client";
import { withUserContext } from "../../src/lib/db/context";
import type { MailMessage } from "../../src/lib/mail";
import { exportAccount } from "../../src/lib/services/account";
import {
  UserError,
  acceptShare,
  createList,
  createShareLink,
  inviteByEmail,
  joinedListByToken,
  ownerListView,
  publicListByToken,
  revokeShareLink,
} from "../../src/lib/services/wishlist";
import { resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const { db, pool: appPool } = createDb(urls.app);
const authPool = new Pool({ connectionString: urls.auth });
const admin = new Pool({ connectionString: urls.migrator });

const person = async (name: string, email = `${name.toLowerCase()}-${randomUUID()}@example.test`) => {
  const id = randomUUID();
  await admin.query("insert into users (id, email, email_verified, display_name) values ($1,$2,true,$3)", [
    id,
    email,
    name,
  ]);
  return { id, email };
};
const list = async (title: string) => {
  const owner = await person(`${title}Owner`);
  return { owner: owner.id, ownerEmail: owner.email, listId: await createList(db, owner.id, { title }) };
};

const sent: MailMessage[] = [];
const mailing = { send: async (m: MailMessage) => void sent.push(m), origin: "https://mochi.example" };
const invite = (who: string, listId: string, email: unknown) => inviteByEmail(db, who, listId, email, mailing);
const tokenIn = (mail: MailMessage) => mail.text.match(/https:\/\/mochi\.example\/join\/([A-Za-z0-9_-]+)\//)![1];
const lastToken = () => tokenIn(sent.at(-1)!);
const invitations = async (owner: string, listId: string) =>
  (await ownerListView(db, owner, listId))!.invitations.map((i) => i.email);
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
  await authPool.end();
  await admin.end();
});

describe("inviting by e-mail", () => {
  it("sends a link that names the sender and the list, and shows the invitation as pending", async () => {
    const { owner, listId } = await list("Birthday");
    sent.length = 0;
    await invite(owner, listId, "  Ann@Example.test ");
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("ann@example.test");
    expect(sent[0].subject).toBe("BirthdayOwner shared a wishlist with you: Birthday");
    expect(tokenIn(sent[0]).length).toBeGreaterThanOrEqual(43);
    expect(await invitations(owner, listId)).toEqual(["ann@example.test"]);
    expect((await ownerListView(db, owner, listId))!.links).toEqual([]);
    expect(await publicListByToken(db, lastToken())).toMatchObject({ title: "Birthday", invitation: true });
    expect(await publicListByToken(db, await createShareLink(db, owner, listId))).toMatchObject({ invitation: false });
  });

  it("is accepted by the invited address only, once, and the link then leads that person to the list", async () => {
    const { owner, listId } = await list("Wedding");
    const bea = await person("Bea");
    const other = await person("Other");
    await invite(owner, listId, bea.email);
    const token = lastToken();
    expect(await failure(acceptShare(db, other.id, token))).toBe("This link is not valid any more.");
    expect(await joinedListByToken(db, bea.id, token)).toBeNull();
    expect(await acceptShare(db, bea.id, token)).toBe(listId);
    expect(await joinedListByToken(db, bea.id, token)).toBe(listId);
    expect(await joinedListByToken(db, other.id, token)).toBeNull();
    expect(await joinedListByToken(db, owner, token)).toBeNull();
    expect(await invitations(owner, listId)).toEqual([]);
    expect((await ownerListView(db, owner, listId))!.people.map((p) => p.name)).toEqual(["Bea"]);
  });

  it("sends the same link again, and looks the same for somebody already on the list", async () => {
    const { owner, listId } = await list("Again");
    const cal = await person("Cal");
    await acceptShare(db, cal.id, await createShareLink(db, owner, listId));
    sent.length = 0;
    await invite(owner, listId, cal.email);
    await invite(owner, listId, cal.email.toUpperCase());
    expect(sent.map(tokenIn)).toEqual([tokenIn(sent[0]), tokenIn(sent[0])]);
    expect(await invitations(owner, listId)).toEqual([cal.email]);
  });

  it("can be withdrawn", async () => {
    const { owner, listId } = await list("Withdrawn");
    await invite(owner, listId, "dan@example.test");
    const token = lastToken();
    await revokeShareLink(db, owner, (await ownerListView(db, owner, listId))!.invitations[0].id);
    expect(await invitations(owner, listId)).toEqual([]);
    expect(await publicListByToken(db, token)).toBeNull();
  });

  it("does not claim to have withdrawn an invitation that was accepted meanwhile", async () => {
    const { owner, listId } = await list("Meanwhile");
    const hal = await person("Hal");
    await invite(owner, listId, hal.email);
    const [{ id }] = (await ownerListView(db, owner, listId))!.invitations;
    await acceptShare(db, hal.id, lastToken());
    expect(await failure(revokeShareLink(db, owner, id))).toBe(
      "It was already used or removed. Check who is on the list.",
    );
    expect((await ownerListView(db, owner, listId))!.people.map((p) => p.name)).toEqual(["Hal"]);
  });

  it("refuses a bad address, one's own, and anybody but the owner", async () => {
    const { owner, ownerEmail, listId } = await list("Refused");
    const eli = await person("Eli");
    await acceptShare(db, eli.id, await createShareLink(db, owner, listId));
    sent.length = 0;
    for (const bad of ["", "eli", "a@b", "a@b.cd, e@f.gh", "<a@b.cd>", "a@b..cd", "a@.b.cd", `${"x".repeat(250)}@b.cd`, undefined])
      expect(await failure(invite(owner, listId, bad))).toBe("Write an e-mail address, for example anna@example.com.");
    expect(await failure(invite(owner, listId, ownerEmail))).toBe("That is your own address.");
    for (const who of [eli.id, (await person("Stranger")).id])
      expect(await failure(invite(who, listId, "x@example.test"))).toBe("You are not allowed to do that.");
    expect(sent).toEqual([]);
  });

  it("takes a plus tag and a subdomain", async () => {
    const { owner, listId } = await list("Dots");
    await invite(owner, listId, "a.b+c@sub.example.test");
    expect(await invitations(owner, listId)).toEqual(["a.b+c@sub.example.test"]);
  });

  it("says so when the e-mail could not be sent", async () => {
    const { owner, listId } = await list("Broken");
    const broken = { ...mailing, send: () => Promise.reject(new Error("smtp down")) };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await failure(inviteByEmail(db, owner, listId, "f@example.test", broken))).toBe(
      "The e-mail could not be sent. Try again later.",
    );
    expect(log).toHaveBeenCalledWith("sending an invitation failed:", "smtp down");
    log.mockRestore();
  });

  it("says who invites, to what and how to accept", async () => {
    const { owner, listId } = await list("Picnic");
    await invite(owner, listId, "h@example.test");
    const mail = sent.at(-1)!;
    const url = `https://mochi.example/join/${tokenIn(mail)}/`;
    expect(mail.text).toBe(
      "PicnicOwner invited you to the wishlist “Picnic” on Mochi.\n\n" +
        `Open it here:\n${url}\n\n` +
        "To see the wishes, sign in with this e-mail address (h@example.test) and join.\n\n" +
        "If you do not know PicnicOwner, ignore this message.\n",
    );
    for (const part of [
      ">PicnicOwner shared a wishlist with you</h1>",
      "PicnicOwner invited you to the wishlist “Picnic” on Mochi.</p>",
      "sign in with this e-mail address (h@example.test) and join.</p>",
      `href="${url}"`,
      ">Open the wishlist</a>",
      "If you do not know PicnicOwner, ignore this message.</p>",
    ])
      expect(mail.html).toContain(part);
  });

  it("writes the invitation in the language of whoever sends it", async () => {
    const { owner, listId } = await list("Oslava");
    await withLocale("sk", () => invite(owner, listId, "sk@example.test"));
    const mail = sent.at(-1)!;
    expect(mail.subject).toBe("OslavaOwner s tebou zdieľa zoznam prianí: Oslava");
    expect(mail.text).toContain("do zoznamu „Oslava“");
    expect(mail.html).toContain('<html lang="sk">');
  });

  it("keeps a title typed over several lines on one line of the subject", async () => {
    const { owner, listId } = await list("Big \n\n  party");
    await invite(owner, listId, "g@example.test");
    expect(sent.at(-1)!.subject).toMatch(/shared a wishlist with you: Big party$/);
  });

  it("takes an address of 254 characters, the longest there is, and no longer one", async () => {
    const { owner, listId } = await list("Long");
    const address = (length: number) => `${"a".repeat(length - "@example.test".length)}@example.test`;
    await invite(owner, listId, address(254));
    expect(await invitations(owner, listId)).toEqual([address(254)]);
    expect(await failure(invite(owner, listId, address(255)))).toMatch(/Write an e-mail address/);
  });
});

describe("the daily limit", () => {
  /** As if `count` invitations had gone out `hoursAgo` hours ago, on top of the ones there. */
  const used = async (owner: string, count: number, hoursAgo = 0) =>
    admin.query(
      `update users set invites_at = invites_at || array(select now() - make_interval(hours => $3) from generate_series(1, $2))
       where id = $1`,
      [owner, count, hoursAgo],
    );
  const LIMIT = "You can send 20 invitations in 24 hours. Try again later.";

  it("allows twenty, over all lists", async () => {
    const { owner, listId } = await list("Limit");
    const second = await createList(db, owner, { title: "Second" });
    for (let i = 0; i < 20; i++) await invite(owner, i % 2 ? listId : second, `g${i}@example.test`);
    sent.length = 0;
    expect(await failure(invite(owner, listId, "one-more@example.test"))).toBe(LIMIT);
    expect(sent).toEqual([]);
    expect(await invitations(owner, listId)).not.toContain("one-more@example.test");
  });

  it("counts any last 24 hours, not days starting with the first one", async () => {
    const { owner, listId } = await list("Window");
    await used(owner, 1, 25);
    await used(owner, 19, 1);
    await invite(owner, listId, "w1@example.test");
    expect(await failure(invite(owner, listId, "w2@example.test"))).toBe(LIMIT);
  });

  it("cannot be passed by asking at the same moment", async () => {
    const { owner, listId } = await list("Parallel");
    await used(owner, 19);
    const results = await Promise.all([1, 2, 3].map((i) => failure(invite(owner, listId, `p${i}@example.test`))));
    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(results.filter((r) => r === LIMIT)).toHaveLength(2);
  });

  it("cannot be reset by the application role, and is part of the export with the pending invitations", async () => {
    const { owner, listId } = await list("Exported");
    await invite(owner, listId, "gil@example.test");
    await expect(
      withUserContext(db, owner, (tx) => tx.execute(sql`update users set invites_at = '{}'`)),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
    const data = await exportAccount(db, authPool, owner);
    expect(data.profile.invites_at).toHaveLength(1);
    expect(data.lists[0].invitations).toEqual(["gil@example.test"]);
  });
});
