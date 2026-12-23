/**
 * End-to-end smoke test over real HTTP against the BUILT Fastify server.
 *
 * Prerequisites: `pnpm db:up` and `pnpm build`. The server is started on port
 * 3996 against the throw-away `mochi_test` database (migrations are applied
 * first; the data of earlier runs is harmless because every user is unique).
 * Magic links are read from the server log (no Mailtrap token is configured).
 *
 *   pnpm build && pnpm test.e2e
 */
import { spawn, execFileSync } from "node:child_process";
import { createWriteStream, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(import.meta.url), "../../..");
const PORT = 3996;
const BASE = `http://localhost:${PORT}`;

if (!existsSync(join(ROOT, "server/entry.fastify.js"))) {
  console.error("server/entry.fastify.js not found: run `pnpm build` first");
  process.exit(2);
}

const env = { ...process.env };
for (const line of readFileSync(join(ROOT, ".env"), "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && env[m[1]] === undefined) env[m[1]] = m[2];
}
for (const k of ["DATABASE_URL_TEST", "DATABASE_URL_TEST_AUTH", "DATABASE_URL_TEST_MIGRATOR"]) {
  if (!env[k] || !env[k].endsWith("/mochi_test")) throw new Error(`${k} must point at mochi_test`);
}
Object.assign(env, {
  PORT: String(PORT),
  HOST: "127.0.0.1",
  BETTER_AUTH_URL: BASE,
  DATABASE_URL: env.DATABASE_URL_TEST,
  DATABASE_URL_AUTH: env.DATABASE_URL_TEST_AUTH,
  MAILTRAP_API_TOKEN: "", // dev mode: the sign-in link is logged instead of mailed
  GOOGLE_CLIENT_ID: "",
  GITHUB_CLIENT_ID: "",
  CLIENT_IP_HEADER: "x-test-ip", // as behind a proxy: every test client gets its own address
});
delete env.NODE_ENV;

execFileSync("npx", ["drizzle-kit", "migrate"], {
  cwd: ROOT,
  env: { ...env, DATABASE_URL_MIGRATOR: env.DATABASE_URL_TEST_MIGRATOR },
  stdio: "pipe",
});

const logPath = join(tmpdir(), "mochi-e2e-server.log");
const log = createWriteStream(logPath);
const server = spawn("node", ["server/entry.fastify.js"], { cwd: ROOT, env });
server.stdout.pipe(log);
server.stderr.pipe(log);
const stop = () => server.kill();
process.on("exit", stop);

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ok  ", name); }
  else { fail++; console.log("  FAIL", name, extra); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let clients = 0;
class Client {
  jar = new Map();
  ip = `10.0.0.${++clients}`;
  async req(path, { method = "GET", form, json, headers = {} } = {}) {
    const url = path.startsWith("http") ? path : BASE + path;
    const h = { origin: BASE, "x-test-ip": this.ip, ...headers };
    if (this.jar.size) h.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    let body;
    if (form) { h["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form).toString(); }
    if (json) { h["content-type"] = "application/json"; body = JSON.stringify(json); }
    const res = await fetch(url, { method: form || json ? "POST" : method, headers: h, body, redirect: "manual" });
    this.lastSetCookies = res.headers.getSetCookie();
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i), value = pair.slice(i + 1);
      if (/max-age=0/i.test(c) || value === "") this.jar.delete(name); else this.jar.set(name, value);
    }
    const text = res.status >= 300 && res.status < 400 ? "" : await res.text();
    return { status: res.status, location: res.headers.get("location"), text };
  }
  get(path) { return this.req(path); }
  /** posts the Qwik action form on `page` whose markup contains `marker` (the navbar sign-out form is always first) */
  async act(page, form, marker) {
    const html = (await this.get(page)).text;
    const needle = marker ?? (form && Object.keys(form).length ? `name="${Object.keys(form)[0]}"` : "");
    const forms = html.split("<form").slice(1).map((f) => f.slice(0, f.indexOf("</form>")));
    const hit = forms.find((f) => f.includes("qaction=") && f.includes(needle) && !f.includes("Sign out"));
    const id = hit?.match(/qaction=([A-Za-z0-9_-]+)/)?.[1];
    if (!id) throw new Error(`no action form containing ${needle} on ${page}`);
    return this.req(`${page}?qaction=${id}`, { form });
  }
}

const sentLinks = () => [...readFileSync(logPath, "utf8").matchAll(/http[^\s"]*magic-link\/verify[^\s"]*/g)].map((m) => m[0]);

async function signIn(client, email) {
  const before = sentLinks().length;
  const r = await client.req("/api/auth/sign-in/magic-link", { json: { email, callbackURL: "/" } });
  for (let i = 0; i < 40 && sentLinks().length === before; i++) await sleep(100);
  const link = sentLinks().at(-1);
  const v = await client.req(link);
  return { requestStatus: r.status, verifyStatus: v.status };
}

try {
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + "/"); break; } catch { await sleep(200); } }

  console.log("## anonymous");
  const anon = new Client();
  const home = await anon.get("/");
  check("home page 200 with the landing", home.status === 200 && home.text.includes("Get started"));
  const gate = await anon.get("/lists/00000000-0000-0000-0000-000000000000/");
  check("protected list redirects to login with return-to", gate.status === 302 && gate.location?.includes("/login/?redirectTo=%2Flists%2F"), gate.location);
  check("auth health endpoint", (await anon.get("/api/auth/ok")).text === '{"ok":true}');
  const login = await anon.get("/login/");
  check("login page 200 with the e-mail form", login.status === 200 && login.text.includes("Email me a sign-in link"));
  check("login: unsafe redirectTo is neutralised", (await anon.get("/login/?redirectTo=https://evil.example/x")).text.includes('value="/"'));
  check("no Google/GitHub buttons without credentials", !login.text.includes("Continue with Google"));
  check("foreign-origin POST to auth with a cookie is refused", (await anon.req("/api/auth/sign-in/magic-link", { json: { email: "a@b.test" }, headers: { origin: "https://evil.example", cookie: "x=y" } })).status === 403);

  console.log("## owner signs in");
  const owner = new Client();
  const s = await signIn(owner, `olga-${Date.now()}@example.test`);
  check("magic link request accepted, verification redirects", s.requestStatus === 200 && s.verifyStatus === 302, JSON.stringify(s));
  check("session cookie stored", [...owner.jar.keys()].some((k) => k.includes("session_token")));
  const home2 = await owner.get("/");
  check("signed-in home shows the empty state", home2.text.includes("Create your first list"));
  check("e-mail is not serialized into the page", !/olga-\d+@example\.test/.test(home2.text));

  console.log("## owner creates a list and wishes");
  const created = await owner.act("/", { title: "Birthday 2027" });
  check("create list redirects to /lists/<id>/", created.status === 302 && /\/lists\/[0-9a-f-]{36}\/$/.test(created.location ?? ""), created.location);
  const listPath = new URL(created.location, BASE).pathname;
  let page = (await owner.get(listPath)).text;
  check("empty-list onboarding is shown", page.includes("Your list is empty"));
  await owner.act(listPath, { cmd: "addItem", name: "Mountain bike", url: "https://shop.example/bike", price: "499,00" });
  await owner.act(listPath, { cmd: "addItem", name: "Hostile link", url: "javascript:alert(1)" });
  page = (await owner.get(listPath)).text;
  check("item listed with its price", page.includes("Mountain bike") && page.includes("499.00"));
  check("javascript: URL dropped", !/javascript:/i.test(page));
  check("share panel offered", page.includes("Create a share link"));

  await owner.act(listPath, { cmd: "createLink" });
  page = (await owner.get(listPath)).text;
  const joinUrl = page.match(/http:\/\/localhost:3996\/join\/[A-Za-z0-9_-]+/)?.[0];
  check("share link shown", !!joinUrl);
  const joinPath = new URL(joinUrl).pathname + "/";

  console.log("## anonymous visitor opens the share link");
  const visitor = new Client();
  const pub = await visitor.get(joinPath);
  check("public page shows the list, its items and the owner's name", pub.status === 200 && pub.text.includes("Mountain bike") && /olga-\d+(&#39;|')s wishlist/.test(pub.text), pub.text.slice(0, 200));
  check("public page offers sign-in", pub.text.includes("Sign in to join"));
  check("public page has NO reservation status or controls", !/>Reserve<|Reserved|organiz|Join this gift/i.test(pub.text));
  check("bogus token: 404", (await visitor.get("/join/nope/")).status === 404);

  console.log("## guest signs in, joins, reserves");
  const guest = new Client();
  await signIn(guest, `gita-${Date.now()}@example.test`);
  const joinPage = await guest.get(joinPath);
  check("signed-in guest sees the Join button", joinPage.text.includes("Join this list"));
  const joined = await guest.act(joinPath, {}, "Join this list");
  check("joining redirects to the list", joined.status === 302 && joined.location === listPath, joined.location);
  page = (await guest.get(listPath)).text;
  check("guest view offers Reserve", page.includes("Reserve"));
  check("guest view is not the owner view", !page.includes("Add to list"));
  const itemId = page.match(/name="itemId"[^>]*value="([0-9a-f-]{36})"|value="([0-9a-f-]{36})"[^>]*name="itemId"/);
  const bikeId = (itemId?.[1] ?? itemId?.[2]);
  await guest.act(listPath, { cmd: "reserve", itemId: bikeId });
  page = (await guest.get(listPath)).text;
  check("guest now organizes the gift", page.includes("You are organizing this gift"));
  check("guest sees own share of 100 %", page.includes('value="100"'));

  console.log("## pool forms");
  /** the value of the hidden field `name` in the first form on the list page that contains `near` */
  const field = async (client, name, near = `name="${name}"`) => {
    const html = (await client.get(listPath)).text;
    const form = html.split("<form").slice(1).map((f) => f.slice(0, f.indexOf("</form>"))).find((f) => f.includes(near) && f.includes(`name="${name}"`));
    const hit = form?.match(new RegExp(`name="${name}"[^>]*value="([^"]+)"|value="([^"]+)"[^>]*name="${name}"`));
    if (!hit) throw new Error(`no field ${name} near ${near}`);
    return hit[1] ?? hit[2];
  };
  const newGuest = async (name) => {
    const c = new Client();
    await signIn(c, `${name}-${Date.now()}@example.test`);
    await c.act(joinPath, {}, "Join this list");
    return c;
  };
  const gus = await newGuest("gus");
  const poolId = await field(gus, "poolId");
  await gus.act(listPath, { cmd: "joinPool", poolId });
  check("join an open pool: 50 % each", (await gus.get(listPath)).text.includes("50 %"));

  const gusId = await field(guest, "userId", "Share of gus");
  await guest.act(listPath, { cmd: "share", poolId, userId: gusId, percent: "20" });
  check("organizer sets a share", (await gus.get(listPath)).text.includes("20 %"));
  await guest.act(listPath, { cmd: "splitMode", poolId, mode: "auto" });
  check("organizer splits equally again", (await gus.get(listPath)).text.includes("50 %"));
  await guest.act(listPath, { cmd: "joinMode", poolId, mode: "approval_required" });

  const hana = await newGuest("hana");
  await hana.act(listPath, { cmd: "joinPool", poolId });
  check("request to join is pending", (await hana.get(listPath)).text.includes("Request sent"));
  await guest.act(listPath, { cmd: "decide", requestId: await field(guest, "requestId"), decision: "decline" });
  const declined = (await hana.get(listPath)).text;
  check("declined guest is told and gets no dead button", declined.includes("The organizer declined your request") && !declined.includes("Ask to join"));

  const ivo = await newGuest("ivo");
  await ivo.act(listPath, { cmd: "joinPool", poolId });
  await guest.act(listPath, { cmd: "decide", requestId: await field(guest, "requestId"), decision: "approve" });
  await ivo.act(listPath, { cmd: "joinPool", poolId });
  check("approved guest joins", (await ivo.get(listPath)).text.includes("You are part of this gift"));
  await ivo.act(listPath, { cmd: "leavePool", poolId });
  check("a member leaves the pool", !(await ivo.get(listPath)).text.includes("You are part of this gift"));

  await guest.act(listPath, { cmd: "transfer", poolId, userId: gusId });
  check("organizer hands the gift over", (await gus.get(listPath)).text.includes("You are organizing this gift"));
  await gus.act(listPath, { cmd: "transfer", poolId, userId: await field(gus, "userId", "Share of gita") });
  check("and back", (await guest.get(listPath)).text.includes("You are organizing this gift"));

  console.log("## owner removes a person");
  const beforeRemoval = (await owner.get(listPath)).text;
  check("owner sees who is on the list", beforeRemoval.includes("People on this list") && /gus-\d+/.test(beforeRemoval));
  await owner.act(listPath, { cmd: "removeMember", userId: gusId });
  check("removed person loses the list", (await gus.get(listPath)).status === 404);
  check("and cannot come back through the link", (await gus.act(joinPath, {}, "Join this list")).text.includes("This link is not valid any more."));

  console.log("## OWNER BLINDNESS over HTTP");
  const op = (await owner.get(listPath)).text;
  check("owner page: no reservation/pool/organizer wording", !/Reserved|organiz|Join this gift|Leave this list/i.test(op));
  check("owner still sees an ordinary wish with 'I received it'", op.includes("Mountain bike") && op.includes("I received it"));
  const attempt = await owner.act(listPath, { cmd: "reserve", itemId: bikeId });
  const after = (await owner.get(listPath)).text;
  check("owner's reserve attempt is rejected with a clear message", attempt.status === 200 && attempt.text.includes("You are not allowed to do that."), String(attempt.status));
  check("still free of reservation data after the attempt", !/Reserved|organiz/i.test(after));

  console.log("## received gift");
  await owner.act(listPath, { cmd: "receive", itemId: bikeId });
  const rec = (await owner.get(listPath)).text;
  check("owner sees 'Received gifts' with the contributor's name", rec.includes("Received gifts") && /From gita-\d+/.test(rec));
  check("contributor shares are not shown to the owner", !/\d\d(\.\d+)?\s?%/.test(rec));

  console.log("## outsider, sign-out");
  const outsider = new Client();
  await signIn(outsider, `otto-${Date.now()}@example.test`);
  check("outsider gets 404 for the list", (await outsider.get(listPath)).status === 404);
  const home3 = (await owner.get("/")).text;
  const soForm = home3.split("<form").slice(1).find((f) => f.slice(0, f.indexOf("</form>")).includes("Sign out"));
  const so = await owner.req(`/?qaction=${soForm.match(/qaction=([A-Za-z0-9_-]+)/)[1]}`, { form: {} });
  console.log("    sign-out Set-Cookie:", JSON.stringify(owner.lastSetCookies));
  check("sign-out clears ALL three Better Auth cookies", owner.lastSetCookies.length === 3 && owner.lastSetCookies.every((c) => /Max-Age=0/i.test(c)), JSON.stringify(owner.lastSetCookies));
  check("sign-out redirects home and clears the session", so.status === 302 && ![...owner.jar.keys()].some((k) => k.includes("session_token")), JSON.stringify([so.status, so.location, [...owner.jar.keys()]]));
  check("after sign-out the list needs login again", (await owner.get(listPath)).status === 302);

  console.log("## the login form cannot be used as an e-mail bomb");
  const countMails = () => (readFileSync(logPath, "utf8").match(/\[mail:dev\]/g) ?? []).length;
  const mailsBefore = countMails();
  const spammer = new Client();
  let limited = false;
  for (let i = 0; i < 9; i++) {
    const r = await spammer.act("/login/", { email: `bomb-${Date.now()}-${i}@example.test`, redirectTo: "/" });
    if (r.text.includes("Too many requests")) limited = true;
  }
  await sleep(500);
  check("a burst of sign-in requests is answered with 'Too many requests'", limited);
  const burstMails = countMails() - mailsBefore;
  check("9 requests produced at most 5 e-mails", burstMails <= 5, String(burstMails));

  console.log("## used sign-in link");
  const late = new Client();
  const sentBefore = sentLinks().length;
  await late.act("/login/", { email: `late-${Date.now()}@example.test`, redirectTo: "/" });
  for (let i = 0; i < 40 && sentLinks().length === sentBefore; i++) await sleep(100);
  const usedLink = sentLinks().at(-1);
  await late.req(usedLink);
  const again = await new Client().req(usedLink);
  check("a used link leads back to the sign-in page", again.status === 302 && again.location?.includes("/login/"), again.location);
  const failedPage = (await new Client().get(new URL(again.location, BASE).pathname + new URL(again.location, BASE).search)).text;
  check("which says what happened", failedPage.includes("Sign-in did not work"));

  console.log("## made-up client addresses");
  const liar = new Client();
  const statuses = [];
  for (let i = 0; i < 9; i++) {
    const r = await liar.req("/api/auth/sign-in/magic-link", { json: { email: `liar-${Date.now()}-${i}@example.test` }, headers: { "x-forwarded-for": `192.0.2.${i}` } });
    statuses.push(r.status);
  }
  check("a made-up x-forwarded-for does not escape the limit", statuses.includes(429), JSON.stringify(statuses));

  console.log("## server log");
  await sleep(300);
  const logText = readFileSync(logPath, "utf8");
  const requestLines = logText.split("\n").filter((l) => l.startsWith("{")).join("\n");
  check("request log has no share or sign-in token", requestLines.includes("/join/***") && !requestLines.includes(joinPath.split("/")[2]) && !requestLines.includes("token="));
  check("no unhandled errors in the server log", !/QWIK ERROR|"level":50|Error:/.test(logText), (logText.match(/.*(QWIK ERROR|"level":50|Error:).*/g) ?? []).slice(0, 3).join("\n"));
} catch (e) {
  fail++;
  console.log("SCRIPT ERROR", e);
} finally {
  stop();
}
console.log(`\npassed: ${pass}  failed: ${fail}`);
process.exit(fail ? 1 : 0);
