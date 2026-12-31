/**
 * Integration tests for Better Auth against the real `mochi_test` database.
 *
 * Covers the magic-link flow end to end (no HTTP server: `auth.handler` takes a
 * Web Request), the bridge from `session.user.id` to RLS (`withUserContext`)
 * and the guard rails (verified e-mail only, no provider tokens, no unsafe linking).
 * Social sign-in runs against stand-ins for GitHub and Google (`fetch` is stubbed).
 */
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { withLocale } from "@qwik.dev/core";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { callAuth, createAuth, displayNameFromEmail, initialDisplayName, stripProviderTokens, validateVerifiedEmail, withClientIp } from "../../src/lib/auth";
import { createDb } from "../../src/lib/db/client";
import { withUserContext } from "../../src/lib/db/context";
import { pgResult, resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const BASE = "http://localhost:5173";

const sent: { to: string; subject: string; text: string; html?: string }[] = [];
const { auth, pool: authPool } = createAuth({
  databaseUrl: urls.auth,
  baseURL: BASE,
  secret: "test-secret-" + randomUUID(),
  sendMail: async (m) => {
    sent.push(m);
  },
});
const { db, pool: appPool } = createDb(urls.app);
const owner = new Pool({ connectionString: urls.migrator });
const rows = async (text: string, params: unknown[] = []) => (await owner.query(text, params)).rows;

const post = (path: string, body: unknown, ip?: string) =>
  auth.handler(
    new Request(BASE + path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE, ...(ip ? { "x-forwarded-for": ip } : {}) },
      body: JSON.stringify(body),
    }),
  );

/** Requests a magic link and returns the URL that was "e-mailed". */
async function requestMagicLink(email: string, ip?: string): Promise<string> {
  const before = sent.length;
  const res = await post("/api/auth/sign-in/magic-link", { email, callbackURL: "/" }, ip);
  expect(res.status).toBe(200);
  // the mail is sent without being awaited
  for (let i = 0; i < 50 && sent.length === before; i++) await new Promise((r) => setTimeout(r, 20));
  expect(sent).toHaveLength(before + 1);
  const link = sent[sent.length - 1].text.match(/https?:\/\/\S+/)?.[0];
  expect(link).toBeTruthy();
  return link!;
}

/** Follows the magic link and returns the `Cookie` header for the new session. */
async function signInWith(link: string, ip?: string): Promise<{ cookie: string; response: Response }> {
  const response = await auth.handler(new Request(link, { headers: { origin: BASE, ...(ip ? { "x-forwarded-for": ip } : {}) } }));
  const cookies = response.headers.getSetCookie().map((c) => c.split(";")[0]);
  return { cookie: cookies.join("; "), response };
}

/** Starts a social sign-in and comes back from the provider with a code, as a browser would. */
async function signInWithProvider(target: typeof auth, provider: "github" | "google", ip?: string): Promise<Response> {
  const headers = { "content-type": "application/json", origin: BASE, ...(ip ? { "x-forwarded-for": ip } : {}) };
  const start = await target.handler(
    new Request(BASE + "/api/auth/sign-in/social", {
      method: "POST",
      headers,
      body: JSON.stringify({ provider, callbackURL: "/", errorCallbackURL: "/login/" }),
    }),
  );
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state")!;
  const cookie = start.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const back = await target.handler(
    new Request(`${BASE}/api/auth/callback/${provider}?code=x&state=${state}`, { headers: { cookie } }),
  );
  expect(back.status).toBe(302);
  return back;
}

beforeAll(async () => {
  await resetTestDb(urls.migrator);
}, 120_000);

afterAll(async () => {
  await authPool.end();
  await appPool.end();
  await owner.end();
});

describe("magic link sign-in", () => {
  const email = `nina-${randomUUID().slice(0, 8)}@example.test`;
  let cookie: string;
  let userId: string;

  it("a failed send looks sent to the visitor and is logged without the address or the link", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = createAuth({
      databaseUrl: urls.auth,
      baseURL: BASE,
      secret: "test-secret-" + randomUUID(),
      sendMail: async () => {
        throw new Error("mail service is down");
      },
    });
    const res = await callAuth(broken.auth, BASE, "/api/auth/sign-in/magic-link", { email, callbackURL: "/" }, "203.0.113.200");
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith("sending the sign-in e-mail failed:", "mail service is down"));
    log.mockRestore();
    await broken.pool.end();
  });

  it("e-mails a link, creates a verified user and a session cookie", async () => {
    const link = await requestMagicLink(email);
    expect(sent[sent.length - 1].to).toBe(email);
    expect(sent[sent.length - 1].subject).toBe("Your Mochi sign-in link");
    // valid for the 10 minutes the message promises
    const [pending] = await rows("select extract(epoch from expires_at - now())::int as s from verifications order by created_at desc limit 1");
    expect(pending.s).toBeGreaterThan(9 * 60);
    expect(pending.s).toBeLessThanOrEqual(10 * 60);

    const signedIn = await signInWith(link);
    expect(signedIn.response.status).toBe(302);
    cookie = signedIn.cookie;
    expect(cookie).toMatch(/session_token=/);

    const users = await rows("select id, email, email_verified, display_name from users where email = $1", [email]);
    expect(users).toHaveLength(1);
    expect(users[0].email_verified).toBe(true);
    expect(users[0].display_name).toBe(displayNameFromEmail(email));
    userId = users[0].id;
  });

  it("exposes our users.id as session.user.id", async () => {
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(session?.user.id).toBe(userId);
    expect(session?.user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(session?.user.name).toBe(displayNameFromEmail(email));
  });

  it("a session lasts a day, and using it an hour later starts the day again", async () => {
    const session = () => auth.api.getSession({ headers: new Headers({ cookie }) });
    const hours = async () =>
      (await rows("select extract(epoch from expires_at - now()) / 3600 as h from sessions where user_id = $1", [userId])).map(
        (r) => Number(r.h),
      );
    const age = (left: string) => owner.query(`update sessions set expires_at = now() + interval '${left}' where user_id = $1`, [userId]);
    expect((await hours())[0]).toBeCloseTo(24, 1);

    // used within an hour of the last refresh: left alone
    await age("23 hours 30 minutes");
    await session();
    expect((await hours())[0]).toBeCloseTo(23.5, 1);

    await age("22 hours");
    await session();
    expect((await hours())[0]).toBeCloseTo(24, 1);
  });

  it("a session lasts as many days as configured", async () => {
    const longer = createAuth({
      databaseUrl: urls.auth,
      baseURL: BASE,
      secret: "test-secret-" + randomUUID(),
      sendMail: async (m) => void sent.push(m),
      sessionDays: 14,
    });
    const before = sent.length;
    await longer.auth.api.signInMagicLink({ body: { email: "long@example.test" }, headers: new Headers() });
    await vi.waitFor(() => expect(sent).toHaveLength(before + 1));
    const link = sent[before].text.match(/https?:\/\/\S+/)![0];
    await longer.auth.handler(new Request(link, { headers: { origin: BASE } }));
    const [{ d }] = await rows(
      "select extract(epoch from s.expires_at - now()) / 86400 as d from sessions s join users u on u.id = s.user_id where u.email = $1",
      ["long@example.test"],
    );
    expect(Number(d)).toBeCloseTo(14, 2);
    await longer.pool.end();
  });

  it("signing in again with the same e-mail reuses the user", async () => {
    await signInWith(await requestMagicLink(email));
    expect(await rows("select count(*)::int as n from users where email = $1", [email])).toEqual([{ n: 1 }]);
    expect((await rows("select count(*)::int as n from sessions where user_id = $1", [userId]))[0].n).toBe(2);
  });

  it("the session identity drives RLS: the user is the owner of what they create", async () => {
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    const uid = session!.user.id;
    await withUserContext(db, uid, (tx) =>
      tx.execute(`insert into lists (owner_id, title) values ('${uid}', 'Via Better Auth')` as never),
    );
    const own = await withUserContext(db, uid, async (tx) => pgResult(await tx.execute("select title from lists" as never)).rows);
    expect(own).toEqual([{ title: "Via Better Auth" }]);
    const others = await withUserContext(db, randomUUID(), async (tx) => pgResult(await tx.execute("select 1 from lists" as never)).rows);
    expect(others).toEqual([]);
  });

  it("a forged or missing session cookie yields no session", async () => {
    expect(await auth.api.getSession({ headers: new Headers() })).toBeNull();
    expect(
      await auth.api.getSession({ headers: new Headers({ cookie: "better-auth.session_token=forged.value" }) }),
    ).toBeNull();
  });

  it("an invalid magic-link token signs nobody in", async () => {
    const bad = `${BASE}/api/auth/magic-link/verify?token=${randomUUID()}&callbackURL=%2F`;
    const { cookie: badCookie } = await signInWith(bad);
    expect(badCookie).not.toMatch(/session_token=/);
  });

  it("a magic link works only once", async () => {
    const link = await requestMagicLink(email);
    expect((await signInWith(link)).cookie).toMatch(/session_token=/);
    expect((await signInWith(link)).cookie).not.toMatch(/session_token=/);
  });
});

describe("language and name card", () => {
  it("the session carries what the app stored, and Better Auth writes none of it", async () => {
    const address = `stored-${randomUUID()}@example.test`;
    const { cookie } = await signInWith(await requestMagicLink(address, "198.51.100.79"), "198.51.100.79");
    await owner.query("update users set locale = 'sk', locale_chosen = true, name_card_closed = true where email = $1", [
      address,
    ]);
    const headers = new Headers({ cookie, origin: BASE });
    const session = await auth.api.getSession({ headers });
    expect(session!.user).toMatchObject({ locale: "sk", localeChosen: true, nameCardClosed: true });
    // the endpoint is off for requests; a call from code must not get past the fields either
    for (const body of [{ locale: "en" }, { localeChosen: false }, { nameCardClosed: false }]) {
      // refused, or dropped with nothing left to do: which of the two depends on the field
      await expect(auth.api.updateUser({ headers, body })).rejects.toThrow(/not allowed|No fields to update/);
    }
    expect(await rows("select locale, locale_chosen, name_card_closed from users where email = $1", [address])).toEqual(
      [{ locale: "sk", locale_chosen: true, name_card_closed: true }],
    );
  });

  it("writes the sign-in e-mail in the language of the request", async () => {
    const ask = async (locale: "en" | "sk") => {
      const address = `mail-${locale}-${randomUUID()}@example.test`;
      await withLocale(locale, () =>
        post("/api/auth/sign-in/magic-link", { email: address, callbackURL: "/" }, "198.51.100.78"),
      );
      await vi.waitFor(() => expect(sent.at(-1)?.to).toBe(address));
      return sent.at(-1)!;
    };
    const slovak = await ask("sk");
    expect(slovak.subject).toBe("Tvoj prihlasovací odkaz do Mochi");
    expect(slovak.text).toContain("platí 10 minút");
    expect(slovak.html).toContain("Odkaz platí 10 minút.</p>");
    expect((await ask("en")).subject).toBe("Your Mochi sign-in link");
  });

  it("a sign-in cannot set them, and the session carries them", async () => {
    const address = `lang-${randomUUID()}@example.test`;
    const res = await post("/api/auth/sign-in/magic-link", {
      email: address,
      callbackURL: "/",
      locale: "sk",
      localeChosen: true,
      nameCardClosed: true,
    }, "198.51.100.77"); // its own address: the limit is per visitor
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(sent.at(-1)?.to).toBe(address));
    const { cookie, response } = await signInWith(sent.at(-1)!.text.match(/https?:\/\/\S+/)![0], "198.51.100.77");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).not.toContain("error");
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(session!.user).toMatchObject({ locale: null, localeChosen: false, nameCardClosed: false });
    expect(await rows("select locale, locale_chosen, name_card_closed from users where email = $1", [address])).toEqual(
      [{ locale: null, locale_chosen: false, name_card_closed: false }],
    );
  });
});

describe("guard rails", () => {
  it("rejects users whose e-mail the provider has not verified", () => {
    expect(validateVerifiedEmail({ user: { email: "a@b.test", emailVerified: false } })).toMatchObject({
      error: "email_not_verified",
      errorDescription: "Your e-mail address must be verified by the sign-in provider.",
    });
    expect(validateVerifiedEmail({ user: { email: "a@b.test", emailVerified: null } })).toBeDefined();
    expect(validateVerifiedEmail({ user: { email: "", emailVerified: true } })).toBeDefined();
    expect(validateVerifiedEmail({ user: { email: "a@b.test", emailVerified: true } })).toBeUndefined();
  });

  it("discards provider tokens", () => {
    const stripped = stripProviderTokens({
      providerId: "google",
      accountId: "123",
      accessToken: "secret-a",
      refreshToken: "secret-r",
      idToken: "secret-i",
      accessTokenExpiresAt: new Date(),
      refreshTokenExpiresAt: new Date(),
    });
    expect(stripped).toMatchObject({ providerId: "google", accountId: "123", accessToken: null, refreshToken: null, idToken: null });
    expect(stripped.accessTokenExpiresAt).toBeNull();
  });

  it("links accounts only by verified e-mail (no trustedProviders)", () => {
    const linking = auth.options.account?.accountLinking;
    expect(linking?.enabled).toBe(true);
    expect((linking as { trustedProviders?: unknown }).trustedProviders).toBeUndefined();
  });

  it("does not offer password sign-in", async () => {
    const res = await post("/api/auth/sign-in/email", { email: "x@example.test", password: "password1234" });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  const signInRequest = (origin: string, body: unknown, cookie?: string) =>
    auth.handler(
      new Request(BASE + "/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) },
        body: JSON.stringify(body),
      }),
    );

  // Better Auth skips these checks when NODE_ENV=test unless `disableOriginCheck: false` is explicit.
  it("refuses requests that carry cookies from a foreign origin (CSRF)", async () => {
    const res = await signInRequest("https://evil.example", { email: "x@example.test" }, "better-auth.session_token=abc");
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "INVALID_ORIGIN" });
  });

  it("refuses a callbackURL on a foreign origin (open redirect)", async () => {
    const res = await signInRequest(BASE, { email: "x@example.test", callbackURL: "https://evil.example/steal" });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "INVALID_CALLBACK_URL" });
  });

  it("callAuth goes through the handler, so anonymous forms are rate limited (direct api calls are not)", async () => {
    const sentTo: string[] = [];
    const { auth: limited, pool } = createAuth({
      databaseUrl: urls.auth,
      baseURL: BASE,
      secret: "ca-" + randomUUID(),
      sendMail: async (m) => {
        sentTo.push(m.to);
      },
    });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 9; i++) {
        statuses.push((await callAuth(limited, BASE, "/api/auth/sign-in/magic-link", { email: `bomb-${i}@example.test` }, "198.51.100.4")).status);
      }
      await new Promise((r) => setTimeout(r, 300));
      expect(statuses).toContain(429);
      expect(sentTo.length).toBeLessThanOrEqual(5); // never more than the limit, whatever the caller does
      // a different client is not affected
      expect((await callAuth(limited, BASE, "/api/auth/sign-in/magic-link", { email: "other@example.test" }, "198.51.100.5")).status).toBe(200);
    } finally {
      await pool.end();
    }
  });

  it("caps sign-in e-mails per address and for the whole app, whoever asks", async () => {
    const sentTo: string[] = [];
    const { auth: limited, pool } = createAuth({
      databaseUrl: urls.auth,
      baseURL: BASE,
      secret: "cap-" + randomUUID(),
      sendMail: async (m) => {
        sentTo.push(m.to.toLowerCase());
      },
    });
    // every request from another client, so the per-client limit stays out of the way
    let client = 0;
    const ask = async (email: string) =>
      (await callAuth(limited, BASE, "/api/auth/sign-in/magic-link", { email }, `198.18.0.${++client}`)).status;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // the answer stays the same when nothing is sent
      for (let i = 0; i < 8; i++) expect(await ask(i % 2 ? "Victim@example.test" : "victim@example.test")).toBe(200);
      expect(sentTo).toHaveLength(5);
      for (let i = 0; i < 110; i++) expect(await ask(`flood-${i}@example.test`)).toBe(200);
      expect(sentTo).toHaveLength(100);
      expect(warn).toHaveBeenCalledWith("a sign-in e-mail was not sent: limit reached");
    } finally {
      warn.mockRestore();
      await pool.end();
    }
  });

  it("a made-up x-forwarded-for does not get a visitor a fresh rate limit", async () => {
    const { auth: limited, pool } = createAuth({
      databaseUrl: urls.auth,
      baseURL: BASE,
      secret: "ip-" + randomUUID(),
      sendMail: async () => {},
    });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 8; i++) {
        const spoofed = new Request(BASE + "/api/auth/sign-in/magic-link", {
          method: "POST",
          headers: { "content-type": "application/json", origin: BASE, "x-forwarded-for": `10.0.0.${i}` },
          body: JSON.stringify({ email: `ip-${i}@example.test` }),
        });
        statuses.push((await limited.handler(withClientIp(spoofed, "203.0.113.9"))).status);
      }
      expect(statuses).toContain(429);
    } finally {
      await pool.end();
    }
  });

  it("rate-limits magic-link requests per client", async () => {
    // a fresh instance has a fresh in-memory counter
    const { auth: limited, pool } = createAuth({
      databaseUrl: urls.auth,
      baseURL: BASE,
      secret: "rl-" + randomUUID(),
      sendMail: async () => {},
    });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 8; i++) {
        const res = await limited.handler(
          new Request(BASE + "/api/auth/sign-in/magic-link", {
            method: "POST",
            headers: { "content-type": "application/json", origin: BASE, "x-forwarded-for": "198.51.100.71" },
            body: JSON.stringify({ email: `rl-${i}@example.test` }),
          }),
        );
        statuses.push(res.status);
      }
      expect(statuses.slice(0, 5).every((st) => st === 200)).toBe(true);
      expect(statuses).toContain(429);
    } finally {
      await pool.end();
    }
  });
});

describe("the display name cannot get around the rules", () => {
  const nameOf = async (email: string) => (await rows("select display_name from users where email = $1", [email]))[0]?.display_name;

  it("Better Auth's own update endpoint is off", async () => {
    const email = `up-${randomUUID().slice(0, 8)}@example.test`;
    const link = await requestMagicLink(email, "192.0.2.71");
    const { cookie } = await signInWith(link, "192.0.2.71");
    const res = await auth.handler(
      new Request(BASE + "/api/auth/update-user", {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE, cookie },
        body: JSON.stringify({ name: "\u202Eevil" }),
      }),
    );
    expect(res.status).toBe(404);
    expect(await nameOf(email)).toBe(displayNameFromEmail(email));
  });

  it("whoever asks for a sign-in link cannot choose the name", async () => {
    const email = `named-${randomUUID().slice(0, 8)}@example.test`;
    const res = await post("/api/auth/sign-in/magic-link", { email, name: "Chosen by a stranger", callbackURL: "/" }, "192.0.2.72");
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ message: "name is not accepted" });
  });

  it("a name from a sign-in provider is cleaned or replaced", () => {
    expect(initialDisplayName("  Ann \n Lee ", "ann@example.test")).toBe("Ann Lee");
    expect(initialDisplayName("\u202Eevil", "ann@example.test")).toBe("ann");
    expect(initialDisplayName("x".repeat(100), "ann@example.test")).toBe("ann");
    expect(initialDisplayName("", "ann@example.test")).toBe("ann");
  });

  it("a long e-mail address gives a name that can be saved", () => {
    expect(displayNameFromEmail(`${"a".repeat(64)}@example.test`)).toBe("a".repeat(60));
  });
});

describe("Google sign-in", () => {
  const google = createAuth({
    databaseUrl: urls.auth,
    baseURL: BASE,
    secret: "test-secret-" + randomUUID(),
    sendMail: async () => {},
    google: { clientId: "test-id", clientSecret: "test-secret" },
  });
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  /** Who "Google" says is signing in. */
  let profile: { sub: string; email: string; email_verified: boolean; name: string };

  const idToken = () => {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const body = `${part({ alg: "RS256", kid: "k1" })}.${part({ iss: "https://accounts.google.com", aud: "test-id", iat: now, exp: now + 600, ...profile })}`;
    return `${body}.${sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url")}`;
  };

  beforeAll(() => {
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith("https://oauth2.googleapis.com/token"))
        return Response.json({ access_token: "secret-access", refresh_token: "secret-refresh", id_token: idToken(), token_type: "Bearer" });
      if (url === "https://www.googleapis.com/oauth2/v3/certs")
        return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256" }] });
      throw new Error(`unexpected request: ${url}`);
    });
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await google.pool.end();
  });

  const account = (email: string) =>
    rows(
      `select u.email_verified, u.display_name, a.provider_id, a.access_token, a.refresh_token, a.id_token
       from users u left join accounts a on a.user_id = u.id where u.email = $1`,
      [email],
    );
  const linked = { provider_id: "google", access_token: null, refresh_token: null, id_token: null };

  it("creates a verified user under the name Google gives, and stores no token", async () => {
    profile = { sub: "g-1", email: `goo-${randomUUID().slice(0, 8)}@example.test`, email_verified: true, name: "Goo Gle" };
    const back = await signInWithProvider(google.auth, "google", "192.0.2.91");
    expect(back.headers.get("location")).not.toContain("error");
    expect(await account(profile.email)).toEqual([{ email_verified: true, display_name: "Goo Gle", ...linked }]);
  });

  it("refuses an address Google has not verified", async () => {
    profile = { sub: "g-2", email: `unv-${randomUUID().slice(0, 8)}@example.test`, email_verified: false, name: "Un Verified" };
    const back = await signInWithProvider(google.auth, "google", "192.0.2.92");
    expect(back.headers.get("location")).toContain("error");
    expect(await account(profile.email)).toEqual([]);
  });

  it("links to the account made by magic link with the same address", async () => {
    const email = `both-${randomUUID().slice(0, 8)}@example.test`;
    await signInWith(await requestMagicLink(email, "192.0.2.93"), "192.0.2.93");
    profile = { sub: "g-3", email, email_verified: true, name: "Other Name" };
    await signInWithProvider(google.auth, "google", "192.0.2.93");
    // one user, and the name they already had
    expect(await account(email)).toEqual([{ email_verified: true, display_name: displayNameFromEmail(email), ...linked }]);
  });
});

describe("magic link tokens", () => {
  it("are not readable in the database, and the link still works once", async () => {
    const email = `hash-${randomUUID().slice(0, 8)}@example.test`;
    const link = await requestMagicLink(email, "192.0.2.90");
    const token = new URL(link).searchParams.get("token")!;
    expect(await rows("select 1 from verifications where strpos(identifier || value, $1) > 0", [token])).toEqual([]);

    expect((await signInWith(link, "192.0.2.90")).cookie).toMatch(/session_token=/);
    expect((await signInWith(link, "192.0.2.90")).cookie).not.toMatch(/session_token=/);
  });
});

describe("sessions", () => {
  // a browser drops an expired cookie, so Better Auth never comes across the row again
  it("expired ones are deleted when somebody signs in", async () => {
    const email = `gone-${randomUUID().slice(0, 8)}@example.test`;
    await signInWith(await requestMagicLink(email, "192.0.2.81"), "192.0.2.81");
    await owner.query("update sessions set expires_at = now() - interval '1 minute' where user_id = (select id from users where email = $1)", [email]);
    const other = `back-${randomUUID().slice(0, 8)}@example.test`;
    await signInWith(await requestMagicLink(other, "192.0.2.82"), "192.0.2.82");
    expect(await rows("select 1 from sessions where expires_at < now()")).toEqual([]);
    expect(await rows("select 1 from sessions s join users u on u.id = s.user_id where u.email = $1", [other])).toHaveLength(1);
  });
});

describe("social sign-in", () => {
  const email = `gita-${randomUUID().slice(0, 8)}@example.test`;
  const github = createAuth({
    databaseUrl: urls.auth,
    baseURL: BASE,
    secret: "test-secret-" + randomUUID(),
    sendMail: async () => {},
    github: { clientId: "test-id", clientSecret: "test-secret" },
  });
  let issued = 0;

  beforeAll(() => {
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith("https://github.com/login/oauth/access_token")) {
        issued++;
        return Response.json({ access_token: `secret-access-${issued}`, token_type: "bearer", scope: "user:email" });
      }
      if (url === "https://api.github.com/user") return Response.json({ id: 4242, login: "gita", name: "Gita", email });
      if (url === "https://api.github.com/user/emails") return Response.json([{ email, primary: true, verified: true }]);
      throw new Error(`unexpected request: ${url}`);
    });
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await github.pool.end();
  });

  async function signInWithGitHub() {
    const back = await signInWithProvider(github.auth, "github");
    expect(back.headers.get("location")).not.toContain("error");
  }

  const tokens = () =>
    rows(
      `select a.access_token, a.refresh_token, a.id_token from accounts a join users u on u.id = a.user_id
       where u.email = $1`,
      [email],
    );

  it("stores no provider token, neither when the account is created nor when it signs in again", async () => {
    await signInWithGitHub();
    expect(await tokens()).toEqual([{ access_token: null, refresh_token: null, id_token: null }]);
    await signInWithGitHub();
    expect(issued).toBe(2);
    expect(await tokens()).toEqual([{ access_token: null, refresh_token: null, id_token: null }]);
  });

  it("leaves no user behind when the account cannot be saved", async () => {
    await rows("delete from users where email = $1", [email]);
    await rows("revoke insert on accounts from mochi_auth");
    try {
      await signInWithProvider(github.auth, "github");
    } finally {
      await rows("grant insert on accounts to mochi_auth");
    }
    expect(await rows("select 1 from users where email = $1", [email])).toEqual([]);
  });
});
