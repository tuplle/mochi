/**
 * Passkeys against the real `mochi_test` database: a software authenticator
 * registers and signs in through `auth.handler`, as a browser would.
 */
import { randomUUID } from "node:crypto";
import { withLocale } from "@qwik.dev/core";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuth } from "../../src/lib/auth";
import { createDb } from "../../src/lib/db/client";
import { eraseAccount } from "../../src/lib/services/account";
import { softwarePasskey } from "../helpers/authenticator";
import { resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const BASE = "http://localhost:5173";

const sent: { to: string; subject: string; text: string; html?: string }[] = [];
const { auth, pool: authPool } = createAuth({
  databaseUrl: urls.auth,
  baseURL: BASE,
  secret: "test-secret-" + randomUUID(),
  sendMail: async (m) => void sent.push(m),
});
const { db, pool: appPool } = createDb(urls.app);
const admin = new Pool({ connectionString: urls.migrator });
const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;

beforeAll(async () => {
  await resetTestDb(urls.migrator);
}, 120_000);

afterAll(async () => {
  await authPool.end();
  await appPool.end();
  await admin.end();
});

let visitors = 0;
/** A browser with its own address and cookies. */
function browser() {
  let ip = `203.0.113.${++visitors}`;
  const jar = new Map<string, string>();
  const send = async (path: string, body?: unknown) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await auth.handler(
      new Request(new URL(path, BASE), {
        method: body === undefined ? "GET" : "POST",
        headers: {
          origin: BASE,
          "x-forwarded-for": ip,
          ...(cookie ? { cookie } : {}),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    for (const set of res.headers.getSetCookie()) {
      const [name, ...value] = set.split(";")[0].split("=");
      jar.set(name, value.join("="));
    }
    return res;
  };
  return {
    send,
    /** The same browser from another address. */
    move: () => void (ip = `203.0.113.${++visitors}`),
    session: async () => (await send("/api/auth/get-session").then((r) => r.json())) as { user: { id: string } } | null,
    async signInByMail(email: string) {
      const before = sent.length;
      await send("/api/auth/sign-in/magic-link", { email, callbackURL: "/" });
      await vi.waitFor(() => expect(sent).toHaveLength(before + 1));
      await send(sent[before].text.match(/https?:\/\/\S+/)![0]);
      sent.length = 0;
    },
  };
}
type Browser = ReturnType<typeof browser>;

async function signedIn() {
  const email = `p-${randomUUID().slice(0, 8)}@example.test`;
  const b = browser();
  await b.signInByMail(email);
  return { b, email, userId: (await b.session())!.user.id };
}

const options = async (b: Browser, kind: "register" | "authenticate") =>
  (await (await b.send(`/api/auth/passkey/generate-${kind}-options`)).json()) as {
    challenge: string;
    rpId?: string;
    userVerification?: string;
    authenticatorSelection?: { residentKey: string; userVerification: string };
    user?: { name: string };
  };

async function register(b: Browser, how?: { verified: boolean }) {
  const key = softwarePasskey(BASE);
  const { challenge } = await options(b, "register");
  const res = await b.send("/api/auth/passkey/verify-registration", { response: key.register(challenge, how) });
  return { key, res };
}

async function signInWithPasskey(b: Browser, key: ReturnType<typeof softwarePasskey>, how?: { verified: boolean }) {
  const { challenge } = await options(b, "authenticate");
  return b.send("/api/auth/passkey/verify-authentication", { response: key.signIn(challenge, how) });
}

const passkeysOf = (userId: string) => rows("select * from passkeys where user_id = $1", [userId]);

describe("passkeys", () => {
  it("asks for a discoverable key and for PIN or biometrics, bound to the app's host", async () => {
    const { b } = await signedIn();
    const registration = await options(b, "register");
    expect(registration.authenticatorSelection).toMatchObject({ residentKey: "required", userVerification: "required" });
    expect(await options(browser(), "authenticate")).toMatchObject({ rpId: "localhost", userVerification: "required" });
  });

  it("is added by a signed-in user, who is told by e-mail, and signs them in later", async () => {
    const { b, email, userId } = await signedIn();
    const { key, res } = await register(b);
    expect(res.status).toBe(200);
    expect(await passkeysOf(userId)).toMatchObject([{ credential_id: key.id, name: null }]);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ to: email, subject: "A passkey was added to your Mochi account" });
    expect(sent[0].text).toContain(`${BASE}/account/`);
    const warning = "If it was not you, sign in and remove it on the account page.";
    expect(sent[0].text).toBe(`A passkey was added to your Mochi account. ${warning}\n\n${BASE}/account/`);
    for (const part of [
      '<html lang="en">',
      ">New passkey</h1>",
      "A passkey was added to your Mochi account.</p>",
      `${warning}</p>`,
      `href="${BASE}/account/"`,
      ">Your account</a>",
    ])
      expect(sent[0].html).toContain(part);
    sent.length = 0;

    const later = browser();
    expect((await signInWithPasskey(later, key)).status).toBe(200);
    expect((await later.session())?.user.id).toBe(userId);
    expect(Number((await passkeysOf(userId))[0].counter)).toBe(2);
  });

  it("is announced in the language of the browser that added it", async () => {
    const { b } = await signedIn();
    await withLocale("sk", () => register(b));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].subject).toBe("K tvojmu účtu v Mochi pribudol prístupový kľúč");
    expect(sent[0].html).toContain('<html lang="sk">');
    sent.length = 0;
  });

  it("is added even when the warning cannot be sent, which is logged", async () => {
    const { b } = await signedIn();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.spyOn(sent, "push").mockImplementationOnce(() => {
      throw new Error("smtp down");
    });
    expect((await register(b)).res.status).toBe(200);
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith("sending the passkey e-mail failed:", "smtp down"));
    send.mockRestore();
    log.mockRestore();
  });

  it("cannot be added without a session", async () => {
    const res = await browser().send("/api/auth/passkey/generate-register-options");
    expect(res.status).toBe(401);
  });

  it("cannot be added by a session that is more than a day old", async () => {
    const { b, userId } = await signedIn();
    await rows("update sessions set created_at = now() - interval '25 hours' where user_id = $1", [userId]);
    const res = await b.send("/api/auth/passkey/generate-register-options");
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "SESSION_NOT_FRESH" });
  });

  it("is refused without PIN or biometrics, at registration and at sign-in", async () => {
    const { b, userId } = await signedIn();
    expect((await register(b, { verified: false })).res.status).toBe(400);
    expect(await passkeysOf(userId)).toEqual([]);
    expect(sent).toEqual([]);

    const { key } = await register(b);
    const later = browser();
    expect((await signInWithPasskey(later, key, { verified: false })).status).toBeGreaterThanOrEqual(400);
    expect(await later.session()).toBeNull();
    sent.length = 0;
  });

  it("takes no name from the browser, neither for the key nor later", async () => {
    const { b, userId } = await signedIn();
    expect((await b.send("/api/auth/passkey/generate-register-options?name=x")).status).toBe(400);
    const { challenge } = await options(b, "register");
    const body = { response: softwarePasskey(BASE).register(challenge), name: "Call 0900 123" };
    expect((await b.send("/api/auth/passkey/verify-registration", body)).status).toBe(400);
    expect(await passkeysOf(userId)).toEqual([]);
    expect((await b.send("/api/auth/passkey/update-passkey", { id: randomUUID(), name: "x" })).status).toBe(404);
    expect(sent).toEqual([]);
  });

  it("is removed only by its owner", async () => {
    const mine = await signedIn();
    await register(mine.b);
    const [{ id }] = await passkeysOf(mine.userId);
    sent.length = 0;

    const other = await signedIn();
    expect((await other.b.send("/api/auth/passkey/delete-passkey", { id })).status).toBeGreaterThanOrEqual(400);
    expect(await passkeysOf(mine.userId)).toHaveLength(1);
    expect((await mine.b.send("/api/auth/passkey/delete-passkey", { id })).status).toBe(200);
    expect(await passkeysOf(mine.userId)).toEqual([]);
  });

  it("no longer signs in an erased account", async () => {
    const { b, userId } = await signedIn();
    const { key } = await register(b);
    sent.length = 0;
    await eraseAccount(db, userId);

    const later = browser();
    expect((await signInWithPasskey(later, key)).status).toBe(401);
    expect(await later.session()).toBeNull();
  });

  it("warns a limited number of times a day, however many addresses add keys", async () => {
    const { b } = await signedIn();
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      b.move();
      statuses.push((await register(b)).res.status);
    }
    expect(statuses).toEqual(Array<number>(6).fill(200));
    expect(sent).toHaveLength(5);
    sent.length = 0;
  });

  it("an erased account leaves no unfinished registration behind, which holds the address", async () => {
    const { b, email, userId } = await signedIn();
    await options(b, "register");
    const pending = () => rows("select 1 from verifications where strpos(value, $1) > 0", [email]);
    expect(await pending()).toHaveLength(1);
    await eraseAccount(db, userId);
    expect(await pending()).toEqual([]);
  });

  it("limits how often one visitor can try", async () => {
    const b = browser();
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await b.send("/api/auth/passkey/generate-authenticate-options")).status);
    expect(statuses).toEqual([...Array<number>(10).fill(200), 429]);
  });
});
