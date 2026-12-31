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
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { createWriteStream, existsSync, readdirSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderSVG } from "uqr";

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
  PRIVACY_CONTROLLER: "E2E Operator",
  PRIVACY_CONTACT: "privacy@example.test",
});
env.NODE_ENV = "development"; // the only mode in which a sign-in link is logged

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

let pass = 0,
  fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) {
    pass++;
    console.log("  ok  ", name);
  } else {
    fail++;
    console.log("  FAIL", name, extra);
  }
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
    if (form) {
      h["content-type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(form).toString();
    }
    if (json) {
      h["content-type"] = "application/json";
      body = JSON.stringify(json);
    }
    const res = await fetch(url, { method: form || json ? "POST" : method, headers: h, body, redirect: "manual" });
    this.lastSetCookies = res.headers.getSetCookie();
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i),
        value = pair.slice(i + 1);
      if (/max-age=0/i.test(c) || value === "") this.jar.delete(name);
      else this.jar.set(name, value);
    }
    const text = res.status >= 300 && res.status < 400 ? "" : await res.text();
    return { status: res.status, location: res.headers.get("location"), text, headers: res.headers };
  }
  get(path) {
    return this.req(path);
  }
  /** posts the Qwik action form on `page` whose markup contains `marker` (the navbar sign-out form is always first) */
  async act(page, form, marker) {
    const html = (await this.get(page)).text;
    const needle = marker ?? (form && Object.keys(form).length ? `name="${Object.keys(form)[0]}"` : "");
    const forms = html
      .split("<form")
      .slice(1)
      .map((f) => f.slice(0, f.indexOf("</form>")));
    const hit = forms.find((f) => f.includes("qaction=") && f.includes(needle) && !f.includes("Sign out"));
    const id = hit?.match(/qaction=([A-Za-z0-9_-]+)/)?.[1];
    if (!id) throw new Error(`no action form containing ${needle} on ${page}`);
    return this.req(`${page}?qaction=${id}`, { form });
  }
}

/** every form that sends `cmd` sits in a popover, so one click cannot run it */
const confirmed = (html, cmd) => {
  const forms =
    html.split("<form").length > 1
      ? (html.match(new RegExp(`name="cmd"[^>]*value="${cmd}"|value="${cmd}"[^>]*name="cmd"`, "g")) ?? [])
      : [];
  const inPopover =
    html.match(new RegExp(`<dialog(?=[^>]*\\spopover)[^>]*>(?:(?!</form>)[\\s\\S])*?value="${cmd}"`, "g")) ?? [];
  return forms.length > 0 && inPopover.length === forms.length;
};

const sentLinks = () =>
  [...readFileSync(logPath, "utf8").matchAll(/http[^\s"]*magic-link\/verify[^\s"]*/g)].map((m) => m[0]);

async function signIn(client, email) {
  const before = sentLinks().length;
  const r = await client.req("/api/auth/sign-in/magic-link", { json: { email, callbackURL: "/" } });
  for (let i = 0; i < 40 && sentLinks().length === before; i++) await sleep(100);
  const link = sentLinks().at(-1);
  const v = await client.req(link);
  return { requestStatus: r.status, verifyStatus: v.status };
}

try {
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(BASE + "/");
      break;
    } catch {
      await sleep(200);
    }
  }

  console.log("## anonymous");
  const anon = new Client();
  const home = await anon.get("/");
  check("home page 200 with the landing", home.status === 200 && home.text.includes("Get started"));
  check(
    "the landing welcomes and explains",
    /<h1[^>]*>Wishlists without spoilers</.test(home.text) &&
      ["How it works", "Good to know"].every((t) => home.text.includes(t)),
  );
  check(
    "the landing shows one wish as the owner and as a friend see it",
    ["What you see", "What your friends see", "Reserved"].every((t) => home.text.includes(t)),
  );
  check(
    "each of the two views is named by its caption",
    [...home.text.matchAll(/<figure\b[^>]*>(?:<!--[^>]*-->)*<figcaption\b/g)].length === 2,
  );
  for (const [name, res] of [
    ["home page", home],
    ["auth endpoint", await anon.get("/api/auth/ok")],
  ]) {
    check(
      `${name} sends the security headers, no HSTS over plain http`,
      res.headers.get("x-content-type-options") === "nosniff" &&
        res.headers.get("x-frame-options") === "DENY" &&
        res.headers.get("referrer-policy") === "strict-origin-when-cross-origin" &&
        (res.headers.get("content-security-policy") ?? "").includes("frame-ancestors 'none'") &&
        !res.headers.get("strict-transport-security"),
    );
  }
  const nonceOf = (res) => res.headers.get("content-security-policy")?.match(/script-src 'self' 'nonce-([^']+)'/)?.[1];
  const nonce = nonceOf(home);
  // empty scripts and data blocks (qwik/state, ...) are not executed, script files are covered by 'self'
  const inlineScripts = (res) =>
    [...res.text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
      .filter(([, attrs, body]) => body.trim() && !/\ssrc=|type="(qwik\/|application\/)/.test(attrs))
      .map((m) => m[1]);
  const nonced = (res) => {
    const inline = inlineScripts(res);
    return !!nonceOf(res) && inline.length > 0 && inline.every((attrs) => attrs.includes(`nonce="${nonceOf(res)}"`));
  };
  check("every inline script carries the CSP nonce", nonced(home), JSON.stringify({ nonce, s: inlineScripts(home) }));
  const nowhere = await anon.get("/no-such-page/");
  check(
    "an unknown address says so",
    nowhere.status === 404 && nowhere.text.includes("Page not found") && nonced(nowhere),
    `${nowhere.status}`,
  );
  check("every response gets a new nonce", !!nonce && nonceOf(await anon.get("/")) !== nonce);
  check("every page links to the source code", home.text.includes('href="https://github.com/tuplle/mochi"'));
  const securityTxt = await anon.get("/.well-known/security.txt");
  const expires = Date.parse(securityTxt.text.match(/^Expires: (.+)$/m)?.[1] ?? "");
  check(
    "security.txt names a contact and has not expired",
    securityTxt.status === 200 && securityTxt.text.includes("Contact: https://") && expires > Date.now(),
    `${securityTxt.status} ${securityTxt.text.slice(0, 80)}`,
  );
  const gate = await anon.get("/lists/00000000-0000-0000-0000-000000000000/");
  check(
    "protected list redirects to login with return-to",
    gate.status === 302 && gate.location?.includes("/login/?redirectTo=%2Flists%2F"),
    gate.location,
  );
  check("auth health endpoint", (await anon.get("/api/auth/ok")).text === '{"ok":true}');
  const login = await anon.get("/login/");
  check("login page 200 with the e-mail form", login.status === 200 && login.text.includes("E-mail me a sign-in link"));
  check(
    "login: unsafe redirectTo is neutralised",
    (await anon.get("/login/?redirectTo=https://evil.example/x")).text.includes('value="/"'),
  );
  check("no Google/GitHub buttons without credentials", !login.text.includes("Continue with Google"));
  check(
    "foreign-origin POST to auth with a cookie is refused",
    (
      await anon.req("/api/auth/sign-in/magic-link", {
        json: { email: "a@b.test" },
        headers: { origin: "https://evil.example", cookie: "x=y" },
      })
    ).status === 403,
  );

  console.log("## privacy");
  const privacy = await anon.get("/privacy/");
  check(
    "privacy page names the controller from the environment",
    privacy.status === 200 &&
      privacy.text.includes("E2E Operator") &&
      privacy.text.includes('href="mailto:privacy@example.test"'),
    String(privacy.status),
  );
  check(
    "privacy page says who can see a shared list, and what is kept how long",
    [
      "how many wishes it has and your name without signing in",
      "If you ask for a sign-in link, your address is kept with that request",
      "How long server logs are kept depends on how this installation is run",
    ].every((sentence) => privacy.text.includes(sentence)) && !privacy.text.includes("Everything else is kept"),
  );
  const linksToPrivacy = (html) => html.split('href="/privacy/"').length - 1;
  check("footer links to the privacy page", linksToPrivacy(home.text) === 1);
  check("the sign-in card links to it too", linksToPrivacy(login.text) === 2);
  // the same build without the two variables
  const bare = spawn("node", ["server/entry.fastify.js"], {
    cwd: ROOT,
    env: { ...env, PORT: "3997", PRIVACY_CONTROLLER: "", PRIVACY_CONTACT: "" },
    stdio: "ignore",
  });
  try {
    let res;
    for (let i = 0; i < 50 && !res; i++) res = await fetch("http://localhost:3997/privacy/").catch(() => sleep(200));
    check(
      "without a configured controller the page says so",
      res?.status === 200 && (await res.text()).includes("has not added its contact details"),
    );
  } finally {
    bare.kill();
  }

  console.log("## owner signs in");
  const owner = new Client();
  const s = await signIn(owner, `olga-${Date.now()}@example.test`);
  check(
    "magic link request accepted, verification redirects",
    s.requestStatus === 200 && s.verifyStatus === 302,
    JSON.stringify(s),
  );
  check(
    "session cookie stored",
    [...owner.jar.keys()].some((k) => k.includes("session_token")),
  );
  const home2 = await owner.get("/");
  check("signed-in home shows the empty state", home2.text.includes("Create your first list"));
  check("e-mail is not serialized into the page", !/olga-\d+@example\.test/.test(home2.text));

  console.log("## owner creates a list and wishes");
  const created = await owner.act("/", { title: "Birthday 2027", eventDate: "2027-06-12" });
  check(
    "create list redirects to /lists/<id>/",
    created.status === 302 && /\/lists\/[0-9a-f-]{36}\/$/.test(created.location ?? ""),
    created.location,
  );
  const listPath = new URL(created.location, BASE).pathname;
  let page = (await owner.get(listPath)).text;
  check("empty-list onboarding is shown", page.includes("Your list is empty"));
  await owner.act(listPath, {
    cmd: "addItem",
    name: "Mountain bike",
    url: "https://shop.example/bike",
    price: "499,00",
    icon: "camera",
    priority: "2",
  });
  await owner.act(listPath, { cmd: "addItem", name: "Hostile link", url: "javascript:alert(1)" });
  page = (await owner.get(listPath)).text;
  check("item listed with its price", page.includes("Mountain bike") && page.includes("499.00"));
  check("javascript: URL dropped", !/javascript:/i.test(page));
  check("share panel offered", page.includes("Create a share link"));

  await owner.act(listPath, { cmd: "createLink" });
  page = (await owner.get(listPath)).text;
  const joinUrl = page.match(/http:\/\/localhost:3996\/join\/[A-Za-z0-9_-]+/)?.[0];
  check("share link shown", !!joinUrl);
  check("share link offered as a QR code of exactly that link", page.includes(btoa(renderSVG(joinUrl, { border: 4 }))));
  check("adding a wish opens in a dialog", /<dialog(?=[^>]*\spopover)(?=[^>]*id="addItem")/.test(page));
  check("the link can be copied", page.includes('aria-label="Copy link"'));
  const listResponse = await owner.get(listPath);
  check("inline scripts on the list page carry the nonce", nonced(listResponse));
  const joinPath = new URL(joinUrl).pathname + "/";

  console.log("## anonymous visitor opens the share link");
  const visitor = new Client();
  const pub = await visitor.get(joinPath);
  check(
    "public page shows the list, its owner's name and how many wishes it has",
    pub.status === 200 && /olga-\d+(&#39;|')s list</.test(pub.text) && pub.text.includes("On the list: 2 wishes"),
    pub.text.slice(0, 200),
  );
  // the whole response, the state Qwik serializes into the page included
  const leaked = ["Mountain bike", "Hostile link", "shop.example", "499.00", "Dream wish", "lucide-camera"].filter(
    (part) => pub.text.includes(part),
  );
  check("public page says nothing about the wishes themselves", leaked.length === 0, leaked.join());
  check("public page shows the list's date", pub.text.includes("12 June 2027"));
  const emptyList = new URL((await owner.act("/", { title: "Nothing yet" })).location, BASE).pathname;
  await owner.act(emptyList, { cmd: "createLink" });
  const emptyJoin =
    new URL((await owner.get(emptyList)).text.match(/http:\/\/localhost:3996\/join\/[A-Za-z0-9_-]+/)[0]).pathname + "/";
  const emptyPage = (await visitor.get(emptyJoin)).text;
  check(
    "an empty list says so instead of a number",
    emptyPage.includes("Nothing on the list yet.") && !emptyPage.includes("On the list:"),
  );
  console.log("## link previews");
  const tags = (html) => [...html.matchAll(/<meta[^>]*>/g)].map((m) => m[0]).join("\n");
  for (const [name, html] of [
    ["home", (await visitor.get("/")).text],
    ["invitation", pub.text],
  ]) {
    check(
      `${name}: has a preview card`,
      tags(html).includes(`content="${BASE}/og.png"`) && /property="og:title"/.test(tags(html)),
      tags(html),
    );
  }
  check(
    "the invitation's card says nothing about the list",
    !/Birthday|Mountain|olga/.test(tags(pub.text)),
    tags(pub.text),
  );
  check("the invitation is not for search engines", /<meta(?=[^>]*name="robots")[^>]*content="noindex"/.test(pub.text));
  const image = await fetch(`${BASE}/og.png`);
  check(
    "the preview image is served",
    image.status === 200 && image.headers.get("content-type") === "image/png",
    `${image.status} ${image.headers.get("content-type")}`,
  );

  check("public page offers sign-in", pub.text.includes("Sign in to join"));
  check(
    "public page has NO reservation status or controls",
    !/>Reserve<|Reserved|organiz|Join this gift/i.test(pub.text),
  );
  check("bogus token: 404", (await visitor.get("/join/nope/")).status === 404);

  console.log("## a pasted link");
  const paste = (link) => visitor.act("/", { link });
  const pasted = await paste(`  ${joinUrl}  `);
  check(
    "a pasted share link leads to its invitation",
    pasted.status === 302 && pasted.location === joinPath,
    `${pasted.status} ${pasted.location}`,
  );
  const foreign = await paste(joinUrl.replace("localhost:3996", "evil.example"));
  check(
    "a link to another site is refused",
    foreign.status !== 302 &&
      foreign.text.includes("That is not a link to a Mochi list.") &&
      foreign.text.includes('aria-describedby="open-link-error"'),
    `${foreign.status} ${foreign.location}`,
  );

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
  const memberReturns = await guest.get(joinPath);
  check(
    "the link takes somebody who already joined straight to the list",
    memberReturns.status === 302 && memberReturns.location === listPath,
    `${memberReturns.status} ${memberReturns.location}`,
  );
  check("shared lists have their own page", (await guest.get("/shared/")).text.includes("Birthday 2027"));
  check(
    "a user with only shared lists finds them from home",
    (await guest.get("/")).text.includes("Lists shared with you ("),
  );
  const sharedGate = await anon.get("/shared/");
  check(
    "the shared lists need sign-in",
    sharedGate.status === 302 && sharedGate.location?.includes("redirectTo=%2Fshared%2F"),
    `${sharedGate.status} ${sharedGate.location}`,
  );
  const itemId = page.match(/name="itemId"[^>]*value="([0-9a-f-]{36})"|value="([0-9a-f-]{36})"[^>]*name="itemId"/);
  const bikeId = itemId?.[1] ?? itemId?.[2];
  await guest.act(listPath, { cmd: "reserve", itemId: bikeId });
  page = (await guest.get(listPath)).text;
  check("guest now organizes the gift", page.includes("You are organizing this gift"));
  check("guest sees own share of 100% and the whole price", page.includes("100% · €499.00"));

  console.log("## pool forms");
  /** the value of the hidden field `name` in the first form on the list page that contains `near` */
  const field = async (client, name, near = `name="${name}"`) => {
    const html = (await client.get(listPath)).text;
    const form = html
      .split("<form")
      .slice(1)
      .map((f) => f.slice(0, f.indexOf("</form>")))
      .find((f) => f.includes(near) && f.includes(`name="${name}"`));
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
  const halves = (html) => html.split("50% · €249.50").length - 1;
  check("join an open pool: half each, in percent and euros", halves((await gus.get(listPath)).text) === 2);

  /** the user id behind a name in the organizer's "new organizer" list */
  const memberId = async (client, name) => {
    const html = (await client.get(listPath)).text;
    const hit = html.match(new RegExp(`<option[^>]*value="([0-9a-f-]{36})"[^>]*>\\s*${name}-\\d+`));
    if (!hit) throw new Error(`no member ${name} to hand over to`);
    return hit[1];
  };
  const gusId = await memberId(guest, "gus");
  for (const forged of [
    { cmd: "share", poolId, userId: gusId, percent: "20" },
    { cmd: "splitMode", poolId, mode: "manual" },
  ]) {
    const answer = await guest.act(listPath, forged);
    check(`nobody sets shares by hand: ${forged.cmd} is refused`, answer.text.includes("Unknown action."));
  }
  check("and the split is still equal", halves((await gus.get(listPath)).text) === 2);
  await guest.act(listPath, { cmd: "joinMode", poolId, mode: "approval_required" });

  const hana = await newGuest("hana");
  await hana.act(listPath, { cmd: "joinPool", poolId });
  check("request to join is pending", (await hana.get(listPath)).text.includes("Request sent"));
  await guest.act(listPath, { cmd: "decide", requestId: await field(guest, "requestId"), decision: "decline" });
  const declined = (await hana.get(listPath)).text;
  check(
    "declined guest is told and gets no dead button",
    declined.includes("The organizer declined your request") && !declined.includes("Ask to join"),
  );

  const ivo = await newGuest("ivo");
  await ivo.act(listPath, { cmd: "joinPool", poolId });
  await guest.act(listPath, { cmd: "decide", requestId: await field(guest, "requestId"), decision: "approve" });
  await ivo.act(listPath, { cmd: "joinPool", poolId });
  check("approved guest joins", (await ivo.get(listPath)).text.includes("You are part of this gift"));
  await ivo.act(listPath, { cmd: "leavePool", poolId });
  check("a member leaves the pool", !(await ivo.get(listPath)).text.includes("You are part of this gift"));

  await guest.act(listPath, { cmd: "transfer", poolId, userId: gusId });
  check("organizer hands the gift over", (await gus.get(listPath)).text.includes("You are organizing this gift"));
  await gus.act(listPath, { cmd: "transfer", poolId, userId: await memberId(gus, "gita") });
  check("and back", (await guest.get(listPath)).text.includes("You are organizing this gift"));

  console.log("## confirmations");
  const guestPage = (await guest.get(listPath)).text;
  for (const cmd of ["leavePool", "leaveList"]) check(`guest: ${cmd} asks first`, confirmed(guestPage, cmd));
  const ownerPage = (await owner.get(listPath)).text;
  for (const cmd of ["receive", "removeItem", "revokeLink", "removeMember"])
    check(`owner: ${cmd} asks first`, confirmed(ownerPage, cmd));
  check(
    "the organizer has nothing to type a share into",
    guestPage.includes("Shares are split equally.") && !/name="percent"|Split equally again/.test(guestPage),
  );
  check("wish name cannot be only spaces", /<input(?=[^>]*name="name")[^>]*pattern=/.test(ownerPage));

  check(
    "an organizer with others is told to hand over, without a dead button",
    guestPage.includes("Hand over organizing to someone else first") && !/btn-error[^>]*>\s*Leave gift/.test(guestPage),
  );
  check(
    "leaving the list is explained to an organizer with others, without a dead button",
    guestPage.includes("Others joined a gift you organize") && !/btn-error[^>]*>\s*Leave list/.test(guestPage),
  );

  console.log("## owner removes a person");
  const beforeRemoval = (await owner.get(listPath)).text;
  check(
    "owner sees who is on the list",
    beforeRemoval.includes("People on this list") && /gus-\d+/.test(beforeRemoval),
  );
  await owner.act(listPath, { cmd: "removeMember", userId: gusId });
  check("removed person loses the list", (await gus.get(listPath)).status === 404);
  check(
    "and cannot come back through the link",
    (await gus.act(joinPath, {}, "Join this list")).text.includes("This link is not valid any more."),
  );

  console.log("## OWNER BLINDNESS over HTTP");
  const op = (await owner.get(listPath)).text;
  check(
    "owner page: no reservation/pool/organizer wording",
    !/Reserved|organiz|Join this gift|Leave this list/i.test(op),
  );
  check(
    "owner still sees an ordinary wish with 'I received it'",
    op.includes("Mountain bike") && op.includes("I received it"),
  );
  const ownerHome = (await owner.get("/")).text;
  check(
    "owner home: the landing's example wish is not on it",
    ownerHome.includes("My lists") && !/Reserved|organiz|What your friends see/i.test(ownerHome),
  );
  const attempt = await owner.act(listPath, { cmd: "reserve", itemId: bikeId });
  const after = (await owner.get(listPath)).text;
  check(
    "owner's reserve attempt is rejected with a clear message",
    attempt.status === 200 && attempt.text.includes("You are not allowed to do that."),
    String(attempt.status),
  );
  check("still free of reservation data after the attempt", !/Reserved|organiz/i.test(after));
  check("the message is a toast", /class="toast[\s\S]*?You are not allowed to do that\./.test(attempt.text));
  check("a faded toast does not swallow clicks", /class="toast [^"]*pointer-events-none/.test(attempt.text));

  console.log("## received gift");
  // two givers, so that an amount (half the price) differs from the price the owner knows
  await guest.act(listPath, { cmd: "joinMode", poolId, mode: "open" });
  await ivo.act(listPath, { cmd: "joinPool", poolId });
  const unwrapped = await owner.act(listPath, { cmd: "receive", itemId: bikeId });
  const dialog = unwrapped.text.match(/<dialog[^>]* open[\s\S]*?<\/dialog>/)?.[0] ?? "";
  check("the givers are celebrated right away", dialog.includes("Gifted with love by") && /gita-\d+/.test(dialog));
  const rec = (await owner.get(listPath)).text;
  check(
    "owner sees 'Received gifts' with the contributor's name",
    rec.includes("Received gifts") && /From gita-\d+/.test(rec),
  );
  check("both givers are named", /From gita-\d+, ivo-\d+/.test(rec));
  check("contributor shares are not shown to the owner", !/\d\d(\.\d+)?\s?%/.test(rec) && !/\d\d\s?%/.test(dialog));
  check("nor what each of them paid", !/249\.50/.test(rec) && !/249\.50/.test(unwrapped.text));
  check("the givers still see the split of the finished gift", halves((await ivo.get(listPath)).text) === 2);

  console.log("## display name");
  const card = "How should we call you?";
  const accountLink = (name) => new RegExp(`href="/account/"[^>]*>(?:(?!</a>)[\\s\\S])*${name}`);
  const nora = new Client();
  const noraEmail = `nora-${Date.now()}@example.test`;
  await signIn(nora, noraEmail);
  const noraHome = (await nora.get("/")).text;
  check("a new user is asked how to be called", noraHome.includes(card));
  check("the name in the navbar links to the account page", accountLink("nora-\\d+").test(noraHome));
  const notNow = await nora.act("/", {}, "Not now");
  check("closing the card is remembered", !(await nora.get("/")).text.includes(card));
  const noraElsewhere = new Client();
  await signIn(noraElsewhere, noraEmail);
  check("also in another browser", !(await noraElsewhere.get("/")).text.includes(card));
  check("without a cookie of its own", notNow.status === 200 && !nora.jar.has("mochi_name_card"));
  await nora.act(joinPath, {}, "Join this list");
  const renamed = await nora.act("/account/", { name: "  Nora   Novak " });
  check("renaming says so", renamed.status === 200 && renamed.text.includes("Name saved."), String(renamed.status));
  check("and the same page already shows the new name", accountLink("Nora Novak").test(renamed.text));
  check("others see the new name", (await owner.get(listPath)).text.includes("Nora Novak"));
  check("an empty name is refused", (await nora.act("/account/", { name: "   " })).text.includes("Enter your name."));
  check(
    "a too long name is refused",
    (await nora.act("/account/", { name: "x".repeat(61) })).text.includes("at most 60 characters"),
  );
  check(
    "the account page has no e-mail address in it",
    !/nora-\d+@example\.test/.test((await nora.get("/account/")).text),
  );
  const gate2 = await new Client().get("/account/");
  check(
    "the account page needs sign-in",
    gate2.status === 302 && gate2.location?.includes("redirectTo=%2Faccount%2F"),
    gate2.location,
  );

  const pia = new Client();
  const piaName = `pia-${Date.now()}`;
  await signIn(pia, `${piaName}@example.test`);
  await pia.act("/", { name: piaName });
  check("keeping the suggested name closes the card too", !(await pia.get("/")).text.includes(card));

  console.log("## activity");
  const ownerFeed = (await owner.get("/activity/")).text;
  check("the navbar links to the activity page", /href="\/activity\/"/.test(ownerFeed));
  check("the owner hears who joined", /gita-\d+ joined your list/.test(ownerFeed));
  check(
    "and nothing about gifts or own actions",
    !/was reserved|is free again|the gift for| added | received Mountain/.test(ownerFeed),
  );
  const guestFeed = (await guest.get("/activity/")).text;
  check(
    "a guest reads about wishes and gifts",
    /olga-\d+ added Mountain bike/.test(guestFeed) &&
      /joined the gift for Mountain bike/.test(guestFeed) &&
      /olga-\d+ received Mountain bike/.test(guestFeed),
  );
  check("but not about own actions", !/gita-\d+ (joined|left) /.test(guestFeed));
  const quiet = new Client();
  await signIn(quiet, `quiet-${Date.now()}@example.test`);
  check("a newcomer is told what will show up", (await quiet.get("/activity/")).text.includes("Nothing here yet"));
  const gate3 = await new Client().get("/activity/");
  check(
    "the activity page needs sign-in",
    gate3.status === 302 && gate3.location?.includes("redirectTo=%2Factivity%2F"),
    gate3.location,
  );

  console.log("## removing and deleting what others have gifts on");
  const temp = new URL((await owner.act("/", { title: "Temp list" })).location, BASE).pathname;
  await owner.act(temp, { cmd: "addItem", name: "Telescope" });
  await owner.act(temp, { cmd: "addItem", name: "Binoculars" });
  await owner.act(temp, { cmd: "createLink" });
  const tempJoin =
    new URL((await owner.get(temp)).text.match(/http:\/\/localhost:3996\/join\/[A-Za-z0-9_-]+/)[0]).pathname + "/";
  const rex = new Client();
  const rexEmail = `rex-${Date.now()}@example.test`;
  await signIn(rex, rexEmail);
  await rex.act(tempJoin, {}, "Join this list");
  const wishIds = async () => {
    const html = (await rex.get(temp)).text;
    return [
      ...new Set(
        [...html.matchAll(/name="itemId"[^>]*value="([0-9a-f-]{36})"|value="([0-9a-f-]{36})"[^>]*name="itemId"/g)].map(
          (m) => m[1] ?? m[2],
        ),
      ),
    ];
  };
  const tempWishes = await wishIds(); // Telescope, Binoculars
  for (const id of tempWishes) await rex.act(temp, { cmd: "reserve", itemId: id });

  // editing: the Binoculars are reserved, the owner must not notice
  const binoculars = tempWishes[1];
  const edit = (fields) =>
    owner.act(
      temp,
      { cmd: "editItem", itemId: binoculars, name: "Binoculars", url: "", price: "", description: "", ...fields },
      'value="editItem"',
    );
  const saved = await edit({ price: "80", url: "https://shop.example/bino", description: "8x42" });
  check(
    "editing a reserved wish just says it is saved",
    saved.status === 200 && saved.text.includes("Wish saved."),
    `${saved.status}`,
  );
  const afterEdit = (await owner.get(temp)).text;
  check(
    "the edit form is filled with the saved values",
    /data-saved="80\.00"/.test(afterEdit) && /<textarea[^>]*>8x42<\/textarea>/.test(afterEdit),
  );
  check(
    "a member sees the new note and price",
    ((html) => html.includes("8x42") && html.includes("80.00"))((await rex.get(temp)).text),
  );
  check(
    "and is told about the change",
    (await rex.get("/activity/")).text.includes("Binoculars was changed (name, price or link)"),
  );
  check("a bad link is refused", (await edit({ url: "ftp://shop.example" })).text.includes("starting with https://"));
  const relisted = await owner.act(
    temp,
    { cmd: "editList", title: "Temporary list", description: "for a while" },
    'value="editList"',
  );
  check(
    "the list can be renamed",
    relisted.text.includes("List saved.") && (await rex.get(temp)).text.includes("Temporary list"),
  );

  const tempPage = (await owner.get(temp)).text;
  check("owner: deleteList asks first", confirmed(tempPage, "deleteList"));
  const telescope = tempPage.match(/Telescope[\s\S]*?name="itemId"[^>]*value="([0-9a-f-]{36})"/)?.[1];
  await owner.act(temp, { cmd: "removeItem", itemId: telescope });
  check(
    "a member is told that the reserved wish was removed",
    (await rex.get("/activity/")).text.includes("Telescope was removed from the list"),
  );
  const gone = await owner.act(temp, { cmd: "deleteList" });
  check("deleting a list goes home", gone.status === 302 && gone.location === "/", `${gone.status} ${gone.location}`);
  check(
    "the list is gone for everyone",
    (await rex.get(temp)).status === 404 && (await owner.get(temp)).status === 404,
  );
  check(
    "a member finds it in the feed",
    (await rex.get("/activity/")).text.includes("together with your gift for Binoculars (your share: 100%)"),
  );
  await sleep(500);
  check(
    "and in the mail",
    new RegExp(`to=${rexEmail} subject=Mochi: deleted “Temporary list”`).test(readFileSync(logPath, "utf8")),
  );
  check("the owner's feed says nothing of it", !/Telescope|Binoculars/.test((await owner.get("/activity/")).text));

  console.log("## invitations by e-mail");
  const party = new URL((await owner.act("/", { title: "Party" })).location, BASE).pathname;
  const ivyEmail = `ivy-${Date.now()}@example.test`;
  const invited = await owner.act(party, { cmd: "invite", email: ivyEmail }, 'value="invite"');
  check(
    "inviting says it was sent",
    invited.status === 200 && invited.text.includes("Invitation sent."),
    `${invited.status}`,
  );
  check("the pending invitation is listed", (await owner.get(party)).text.includes(ivyEmail));
  await sleep(300);
  const inviteMail =
    readFileSync(logPath, "utf8")
      .split("[mail:dev]")
      .find((m) => m.includes(`to=${ivyEmail} `)) ?? "";
  const invitePath = inviteMail.match(/http:\/\/localhost:3996(\/join\/[A-Za-z0-9_-]+\/)/)?.[1];
  check(
    "the mail names the list and links to it",
    inviteMail.includes("shared a wishlist with you: Party") && !!invitePath,
  );
  const anonInvite = await new Client().get(invitePath);
  check(
    "the invitation page asks for that address",
    anonInvite.status === 200 && anonInvite.text.includes("sent to one e-mail address"),
  );
  const wrong = await rex.act(invitePath, {}, "Join this list");
  check(
    "another account cannot accept it",
    wrong.text.includes("This account cannot accept the invitation"),
    `${wrong.status}`,
  );
  const ivy = new Client();
  await signIn(ivy, ivyEmail);
  const ivyJoined = await ivy.act(invitePath, {}, "Join this list");
  check(
    "the invited address joins",
    ivyJoined.status === 302 && ivyJoined.location === party,
    `${ivyJoined.status} ${ivyJoined.location}`,
  );
  const reopened = await ivy.get(invitePath);
  check(
    "the link then leads straight to the list",
    reopened.status === 302 && reopened.location === party,
    `${reopened.status} ${reopened.location}`,
  );
  check(
    "the used link offers others a sign-in",
    (await new Client().get(invitePath)).text.includes("Already joined? Sign in"),
  );
  check("the invitation is no longer pending", !(await owner.get(party)).text.includes("Withdraw the invitation"));

  const sideDoor = await owner.act(party, { cmd: "join", token: "x".repeat(43) }, 'value="invite"');
  check(
    "a token cannot be tried through the list page",
    sideDoor.text.includes("Unknown action."),
    `${sideDoor.status}`,
  );

  console.log("## joining resumes after sign-in");
  const picnic = new URL((await owner.act("/", { title: "Picnic" })).location, BASE).pathname;
  await owner.act(picnic, { cmd: "createLink" });
  const picnicJoin =
    new URL((await owner.get(picnic)).text.match(/http:\/\/localhost:3996\/join\/[A-Za-z0-9_-]+/)[0]).pathname + "/";
  const stillOutside = async (client) =>
    (await client.get(picnicJoin)).text.includes("Join this list") && (await client.get(picnic)).status === 404;

  const jan = new Client();
  const wanted = await jan.act(picnicJoin, {}, "Sign in to join");
  check(
    "'Sign in to join' leads to the login page, which returns to the link",
    wanted.status === 302 && wanted.location === `/login/?redirectTo=${encodeURIComponent(picnicJoin)}`,
    `${wanted.status} ${wanted.location}`,
  );
  check(
    "the wish to join is kept in a short-lived cookie for the invitation pages only",
    jan.lastSetCookies.some(
      (c) =>
        c.startsWith("mochi_join=") &&
        [/path=\/join\/(;|$)/i, /httponly/i, /samesite=lax/i, /max-age=1800/i].every((flag) => flag.test(c)),
    ),
    jan.lastSetCookies.join(" | "),
  );
  await signIn(jan, `jan-${Date.now()}@example.test`);
  const resumed = await jan.get(picnicJoin);
  check(
    "after sign-in the link joins and leads to the list",
    resumed.status === 302 && resumed.location === picnic,
    `${resumed.status} ${resumed.location}`,
  );
  await jan.act(picnic, { cmd: "leaveList", listId: picnic.split("/")[2] }, 'value="leaveList"');
  check("the cookie works once: after leaving, the link does not join again", await stillOutside(jan));

  const kim = new Client();
  await signIn(kim, `kim-${Date.now()}@example.test`);
  check("opening a link while signed in joins nothing", await stillOutside(kim));

  const lee = new Client();
  await lee.act(joinPath, {}, "Sign in to join");
  await signIn(lee, `lee-${Date.now()}@example.test`);
  check("the wish to join one list does not join another", await stillOutside(lee));

  const mallory = new Client();
  const intentForm = (await mallory.get(picnicJoin)).text.split("<form").find((f) => f.includes("Sign in to join"));
  const forged = await mallory.req(`${picnicJoin}?qaction=${intentForm?.match(/qaction=([A-Za-z0-9_-]+)/)?.[1]}`, {
    form: {},
    headers: { origin: "https://evil.example" },
  });
  check(
    "another site cannot plant the cookie",
    !!intentForm && forged.status === 403 && !mallory.jar.has("mochi_join"),
    String(forged.status),
  );

  owner.jar.set("mochi_join", picnicJoin.split("/")[2]);
  const ownLink = await owner.get(picnicJoin);
  check(
    "the owner is not joined to their own list, and the cookie is dropped",
    ownLink.status === 200 && ownLink.text.includes("Join this list") && !owner.jar.has("mochi_join"),
    `${ownLink.status} ${ownLink.location}`,
  );

  console.log("## export and account deletion");
  const data = await rex.get("/account/export/");
  check(
    "the export is a JSON of my data",
    data.status === 200 &&
      JSON.parse(data.text).profile.email === rexEmail &&
      data.headers.get("content-disposition")?.includes("attachment"),
    `${data.status}`,
  );
  check("the export needs sign-in", (await new Client().get("/account/export/")).status === 302);
  const accountPage = (await rex.get("/account/")).text;
  check("deleteAccount asks first", confirmed(accountPage, "deleteAccount"));
  const erased = await rex.act("/account/", { cmd: "deleteAccount" }, 'value="deleteAccount"');
  check(
    "deleting the account goes home and signs out",
    erased.status === 302 && erased.location === "/" && ![...rex.jar.keys()].some((k) => k.includes("session_token")),
    `${erased.status} ${erased.location} ${[...rex.jar.keys()]}`,
  );
  check("and shows the public home page", (await rex.get("/")).text.includes("Get started"));
  const again2 = new Client();
  await signIn(again2, rexEmail);
  check(
    "the address can register anew, with nothing left",
    (await again2.get("/")).text.includes("Create your first list"),
  );

  console.log("## outsider, sign-out");
  const outsider = new Client();
  await signIn(outsider, `otto-${Date.now()}@example.test`);
  check("outsider gets 404 for the list", (await outsider.get(listPath)).status === 404);
  const home3 = (await owner.get("/account/")).text;
  const soForm = home3
    .split("<form")
    .slice(1)
    .find((f) => f.slice(0, f.indexOf("</form>")).includes("Sign out"));
  const so = await owner.req(`/account/?qaction=${soForm.match(/qaction=([A-Za-z0-9_-]+)/)[1]}`, { form: {} });
  console.log("    sign-out Set-Cookie:", JSON.stringify(owner.lastSetCookies));
  check(
    "sign-out clears ALL three Better Auth cookies",
    owner.lastSetCookies.length === 3 && owner.lastSetCookies.every((c) => /Max-Age=0/i.test(c)),
    JSON.stringify(owner.lastSetCookies),
  );
  check(
    "sign-out redirects home and clears the session",
    so.status === 302 && ![...owner.jar.keys()].some((k) => k.includes("session_token")),
    JSON.stringify([so.status, so.location, [...owner.jar.keys()]]),
  );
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
  check(
    "a used link leads back to the sign-in page",
    again.status === 302 && again.location?.includes("/login/"),
    again.location,
  );
  const failedPage = (
    await new Client().get(new URL(again.location, BASE).pathname + new URL(again.location, BASE).search)
  ).text;
  check("which says what happened", failedPage.includes("Sign-in did not work"));

  console.log("## made-up client addresses");
  const liar = new Client();
  const statuses = [];
  for (let i = 0; i < 9; i++) {
    const r = await liar.req("/api/auth/sign-in/magic-link", {
      json: { email: `liar-${Date.now()}-${i}@example.test` },
      headers: { "x-forwarded-for": `192.0.2.${i}` },
    });
    statuses.push(r.status);
  }
  check("a made-up x-forwarded-for does not escape the limit", statuses.includes(429), JSON.stringify(statuses));

  console.log("## share link lookups");
  const prober = new Client();
  const probes = [];
  for (let i = 0; i < 31; i++) probes.push((await prober.get("/join/not-a-token/")).status);
  check(
    "30 lookups a minute are answered, the next one is not",
    probes.slice(0, 30).every((s) => s === 404) && probes[30] === 429,
    probes.join(),
  );
  // as a browser asks: anything else gets the refusal as data, not as a page
  const refused = await prober.req(joinPath, { headers: { accept: "text/html" } });
  check(
    "a good link is refused too, with a time to wait",
    refused.status === 429 &&
      refused.headers.get("retry-after") === "60" &&
      refused.text.includes("Wait a minute and try again.") &&
      refused.text.includes("Back to Mochi") &&
      nonced(refused) &&
      !refused.text.includes("Mountain bike"),
    `${refused.status}`,
  );
  check("another visitor is not affected", (await new Client().get(joinPath)).status === 200);

  console.log("## server log");
  await sleep(300);
  const logText = readFileSync(logPath, "utf8");
  const requestLines = logText
    .split("\n")
    .filter((l) => l.startsWith("{"))
    .join("\n");
  check(
    "request log has no share or sign-in token",
    requestLines.includes("/join/***") &&
      !requestLines.includes(joinPath.split("/")[2]) &&
      !requestLines.includes("token="),
  );
  check(
    "no unhandled errors in the server log",
    !/QWIK ERROR|"level":50|Error:/.test(logText),
    (logText.match(/.*(QWIK ERROR|"level":50|Error:).*/g) ?? []).slice(0, 3).join("\n"),
  );
  console.log("## production dependencies");
  // a production install has no devDependencies: what the server imports must be declared
  const declared = Object.keys(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).dependencies);
  const built = ["server/entry.fastify.js", ...readdirSync(join(ROOT, "server/build")).map((f) => `server/build/${f}`)];
  const imported = built.flatMap((f) =>
    [...readFileSync(join(ROOT, f), "utf8").matchAll(/(?:from|import)\s*\(?\s*"([^"./][^"\n]*)"/g)].map((m) => m[1]),
  );
  const missing = imported.filter(
    (i) => !i.startsWith("node:") && !declared.some((d) => i === d || i.startsWith(`${d}/`)),
  );
  check(
    "the server build imports only production dependencies",
    imported.length > 0 && missing.length === 0,
    [...new Set(missing)].join(", "),
  );

  console.log("## error pages");
  // whatever goes wrong, a browser gets a page of the app, never the framework's or a bare message
  const html = { accept: "text/html" };
  const designed = (res, status, title) =>
    res.status === status &&
    res.text.includes("card-title") &&
    res.text.includes(title) &&
    !res.text.includes("<p><strong>");
  const shown = (res) => JSON.stringify({ status: res.status, location: res.location, body: res.text.slice(0, 120) });
  const forger = new Client();
  const forgedForm = await forger.req("/login/", {
    form: { email: "a@b.test" },
    headers: { ...html, origin: "https://evil.example" },
  });
  check(
    "a form from another site: refused on a page of the app",
    designed(forgedForm, 403, "Something went wrong"),
    shown(forgedForm),
  );
  check("... which says nothing about the check", !/CSRF|evil\.example/.test(forgedForm.text), shown(forgedForm));
  for (const method of ["PUT", "PATCH", "DELETE"]) {
    const res = await forger.req("/privacy/", { method, headers: { ...html, origin: "https://evil.example" } });
    check(`... so is ${method}`, res.status === 403, shown(res));
  }
  const mangled = await forger.req("/join/%E0%A4%A", { headers: html });
  check("a mangled address leads to the page for unknown ones", mangled.location === "/not-found/", shown(mangled));

  const BROKEN = "http://127.0.0.1:3997";
  const broken = spawn("node", ["server/entry.fastify.js"], {
    cwd: ROOT,
    env: {
      ...env,
      PORT: "3997",
      BETTER_AUTH_URL: BROKEN,
      // nothing listens there: every query fails
      DATABASE_URL: "postgres://mochi_app:x@127.0.0.1:1/mochi_test",
      DATABASE_URL_AUTH: "postgres://mochi_auth:x@127.0.0.1:1/mochi_test",
    },
    stdio: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    if (await fetch(`${BROKEN}/robots.txt`).catch(() => null)) break;
    await sleep(100);
  }
  const crashed = await forger.req(`${BROKEN}/join/abcdefghijklmnop/`, { headers: html });
  check("database down: a page of the app", designed(crashed, 500, "Something went wrong"), shown(crashed));
  check(
    "... without the reason, with the security headers",
    !/ECONNREFUSED|select|postgres/i.test(crashed.text) && crashed.headers.has("content-security-policy"),
    shown(crashed),
  );
  const link = await forger.req(`${BROKEN}/api/auth/magic-link/verify?token=x&callbackURL=%2F`, { headers: html });
  check(
    "a sign-in link that cannot be checked leads to the sign-in page",
    link.location === "/login/?error=failed",
    shown(link),
  );
  broken.kill();

  const clicker = new Client();
  let tooOften;
  for (let i = 0; i < 7; i++) tooOften = await clicker.req("/api/auth/magic-link/verify?token=x", { headers: html });
  check(
    "a sign-in link clicked too often leads to the sign-in page",
    tooOften.location === "/login/?error=429",
    shown(tooOften),
  );
  check("... which says to wait", (await clicker.get("/login/?error=429")).text.includes("Too many tries"));

  console.log("## language");
  const langOf = (res) => res.text.match(/<html[^>]*\slang="([^"]+)"/)?.[1];
  const speaking = (client, path, acceptLanguage) =>
    client.req(path, { headers: { accept: "text/html", "accept-language": acceptLanguage } });
  const choose = (client, locale, redirectTo = "/", headers) =>
    client.req("/language/", { form: { locale, redirectTo }, headers });

  const polyglot = new Client();
  const first = await speaking(polyglot, "/", "sk-SK,sk;q=0.9,en;q=0.8");
  check("the browser's language is used, without a cookie", langOf(first) === "sk" && !polyglot.jar.has("locale"));
  check("a page says what it varies by", /accept-language/i.test(first.headers.get("vary") ?? ""));
  check(
    "every page offers both languages and says where the choice is kept",
    first.text.includes('action="/language/"') &&
      first.text.includes(">Slovenčina<") &&
      first.text.includes(">English<"),
  );
  const switched = await choose(polyglot, "sk", "/privacy/");
  check(
    "switching goes back to the page",
    switched.status === 303 && switched.location === "/privacy/",
    switched.status,
  );
  const chosen = polyglot.lastSetCookies.find((c) => c.startsWith("locale=")) ?? "";
  check(
    "the choice is kept in a protected cookie for a year",
    chosen.startsWith("locale=sk") &&
      /httponly/i.test(chosen) &&
      /samesite=lax/i.test(chosen) &&
      /max-age=31449600/i.test(chosen),
    chosen,
  );
  check("and beats the browser", langOf(await speaking(polyglot, "/", "en")) === "sk");
  check("also on an error page", langOf(await speaking(polyglot, "/no-such-page/", "en")) === "sk");
  for (const target of ["https://evil.example/", "//evil.example/", "/\\evil.example"]) {
    const res = await choose(new Client(), "sk", target);
    check(`switching never leaves the app (${target})`, res.status === 303 && res.location === "/", res.location);
  }
  const passerby = new Client();
  const bad = await choose(passerby, "de");
  check("an unknown language is ignored", bad.status === 303 && !passerby.jar.has("locale"));
  const direct = await passerby.req("/language/");
  check("opening the address goes home", direct.status === 302 && direct.location === "/", direct.status);
  check(
    "another site cannot switch it",
    (await choose(passerby, "sk", "/", { origin: "https://evil.example" })).status === 403,
  );

  const address = `lang-${Date.now()}@example.test`;
  const laptop = new Client();
  await signIn(laptop, address);
  await choose(laptop, "sk");
  const phone = new Client();
  await signIn(phone, address);
  phone.jar.delete("locale");
  check(
    "the account's choice follows to another device",
    langOf(await speaking(phone, "/", "en")) === "sk" && phone.jar.get("locale") === "sk",
  );
  await choose(phone, "en");
  const borrowed = new Client();
  await choose(borrowed, "sk");
  await signIn(borrowed, address);
  check(
    "at sign-in the account's choice wins over the cookie",
    langOf(await speaking(borrowed, "/", "sk")) === "en" && borrowed.jar.get("locale") === "en",
  );
  const newcomer = `lang-new-${Date.now()}@example.test`;
  const before = new Client();
  await choose(before, "sk");
  await signIn(before, newcomer);
  await speaking(before, "/", "en");
  const later = new Client();
  await signIn(later, newcomer);
  later.jar.delete("locale");
  check("a choice made before signing in becomes the account's", langOf(await speaking(later, "/", "en")) === "sk");

  console.log("## Slovak");
  const sk = JSON.parse(readFileSync(join(ROOT, "messages/sk.json"), "utf8"));
  // what a person can read or hear: the text and the attributes that are spoken or shown
  const readable = (html) => {
    const markup = html.replace(/<(script|style)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, " ");
    const spoken = [
      ...markup.matchAll(/\s(?:aria-label|title|placeholder|alt|content|data-copy|data-done|data-announce)="([^"]*)"/g),
    ];
    return [markup.replace(/<[^>]*>/g, " "), ...spoken.map((match) => match[1])].join("\n");
  };
  const ENGLISH =
    /(?<![\p{L}_-])(the|you|your|and|with|wish|wishes|gift|gifts|sign|save|add|edit|remove|delete|join|share|cancel|copy|back)(?![\p{L}_-])/giu;
  /** the page as a Slovak browser gets it; `keys` are messages that have to be on it */
  const inSlovak = async (name, client, path, ...keys) => {
    const res = await speaking(client, path, "sk");
    const english = [...new Set(readable(res.text).match(ENGLISH) ?? [])];
    const missing = keys.filter((key) => !sk[key] || !res.text.includes(sk[key]));
    check(
      `${name} is in Slovak`,
      langOf(res) === "sk" && english.length === 0 && missing.length === 0,
      `english: ${english.join(" ")} missing: ${missing.join(" ")}`,
    );
    return res.text;
  };
  const values = (html, name) => [
    ...new Set(
      [
        ...html.matchAll(
          new RegExp(`name="${name}"[^>]*value="([0-9a-f-]{36})"|value="([0-9a-f-]{36})"[^>]*name="${name}"`, "g"),
        ),
      ].map((match) => match[1] ?? match[2]),
    ),
  ];
  const stamp = Date.now();
  const person = async (name) => {
    const client = new Client();
    await signIn(client, `${name}-${stamp}@example.test`);
    return client;
  };

  const passer = new Client();
  await inSlovak("the landing page", passer, "/", "landing_title", "landing_start", "preview_title");
  await inSlovak("the sign-in page", passer, "/login/", "login_title", "login_submit");
  await inSlovak("an unknown address", passer, "/neznama-stranka/", "not_found_title", "app_back");
  await inSlovak("an invalid link", passer, "/join/nope/", "invite_invalid_title", "invite_invalid_text");
  const skPrivacy = await inSlovak("the privacy page", passer, "/privacy/", "privacy_title");
  const enPrivacy = (await speaking(passer, "/privacy/", "en")).text;
  for (const [language, html, sentence] of [
    ["Slovak", skPrivacy, "jazyk, ktorý si vyberieš"],
    ["English", enPrivacy, "the language you chose"],
  ]) {
    check(
      `${language} privacy page names the controller and the language cookie`,
      html.includes("E2E Operator") && html.includes(sentence) && !html.includes("remembers for a year that you"),
    );
  }
  const headings = (html) => html.match(/<h2\b/g)?.length;
  check("both say it under the same headings", headings(skPrivacy) === headings(enPrivacy));

  const zuzana = await person("zuzana");
  await inSlovak("the first visit after sign-in", zuzana, "/", "home_first_title", "home_name_title");
  const skList = new URL((await zuzana.act("/", { title: "Narodeniny", eventDate: "2027-06-12" })).location, BASE)
    .pathname;
  for (const wish of [
    { name: "Bicykel", price: "499,00", url: "https://shop.example/bicykel", description: "Modrý", priority: "2" },
    { name: "Kniha", price: "15", priority: "1" },
    { name: "Hrnček" },
    { name: "Stan" },
  ])
    await zuzana.act(skList, { cmd: "addItem", ...wish });
  await zuzana.act(skList, { cmd: "createLink" });
  await zuzana.act(skList, { cmd: "invite", email: `priatelia-${stamp}@example.test` });
  const skJoin =
    new URL((await zuzana.get(skList)).text.match(/http:\/\/localhost:3996\/join\/[A-Za-z0-9_-]+/)[0]).pathname + "/";
  const skInvite = await inSlovak("the invitation page", passer, skJoin, "join_intro", "join_signin_button");
  check(
    "a Slovak visitor is told the number of wishes, not which",
    skInvite.includes("V zozname: 4 priania") && !/Bicykel|Kniha|Hrnček|Stan\b/.test(skInvite),
  );

  const [jano, fero, eva] = [await person("jano"), await person("fero"), await person("eva")];
  const unjoined = await inSlovak("the invitation page after sign-in", jano, skJoin, "join_button");
  check("signing in without joining shows no wishes either", !/Bicykel|Kniha|Hrnček|Stan\b/.test(unjoined));
  for (const guestOfZuzana of [jano, fero, eva]) await guestOfZuzana.act(skJoin, {}, "Join this list");
  await inSlovak("a list with free wishes", jano, skList, "guest_reserve", "guest_leave");
  const wishes = values((await jano.get(skList)).text, "itemId"); // Bicykel, Kniha, Hrnček, Stan
  for (const id of wishes) await jano.act(skList, { cmd: "reserve", itemId: id });
  const pools = values((await fero.get(skList)).text, "poolId"); // in the order of the wishes
  await fero.act(skList, { cmd: "joinPool", poolId: pools[0] });
  await fero.act(skList, { cmd: "joinPool", poolId: pools[2] });
  for (const poolId of [pools[1], pools[3]]) {
    await jano.act(skList, { cmd: "joinMode", poolId, mode: "approval_required" });
    await eva.act(skList, { cmd: "joinPool", poolId });
  }
  await inSlovak(
    "the organizer's list",
    jano,
    skList,
    "pool_organizing",
    "pool_equal",
    "pool_approve",
    "pool_hand_over",
  );
  const requests = values((await jano.get(skList)).text, "requestId"); // Kniha, Stan
  await jano.act(skList, { cmd: "decide", requestId: requests[1], decision: "decline" });
  await inSlovak(
    "the list of somebody waiting and declined",
    eva,
    skList,
    "guest_request_sent",
    "guest_declined",
    "guest_join",
  );
  await inSlovak("a member's list", fero, skList, "pool_member", "pool_leave_member");
  await zuzana.act(skList, { cmd: "receive", itemId: wishes[2] });
  await zuzana.act(
    skList,
    { cmd: "editItem", itemId: wishes[0], name: "Bicykel", price: "450", url: "", description: "" },
    'value="editItem"',
  );
  await zuzana.act(skList, { cmd: "removeItem", itemId: wishes[3] });
  await zuzana.act(skList, { cmd: "addItem", name: "Lampa" });
  await inSlovak("a list with a finished gift", jano, skList, "guest_reserve");
  await inSlovak("the lists shared with me", jano, "/shared/", "nav_shared");
  await inSlovak("the organizer's feed", jano, "/activity/", "activity_title", "activity_done");
  await inSlovak("a member's feed", fero, "/activity/", "activity_title");
  await inSlovak("the feed of somebody declined", eva, "/activity/", "activity_title");
  await inSlovak("the owner's feed", zuzana, "/activity/", "activity_title");
  await inSlovak("the account page", zuzana, "/account/", "account_data_title", "account_delete_button", "passkey_add");

  for (const [name, path] of [
    ["the owner's list", skList],
    ["the owner's home", "/"],
    ["the owner's feed", "/activity/"],
  ]) {
    const text = readable(await inSlovak(`${name} with received gifts`, zuzana, path));
    const told = text.match(/rezerv|organiz|Pridať sa k darčeku|Opustiť zoznam|\d+([.,]\d+)?\s?%/gi);
    check(
      `${name} tells nothing about reservations, in Slovak either`,
      !told,
      String(told?.map((word) => text.slice(text.indexOf(word) - 80, text.indexOf(word) + 40))),
    );
  }

  const mixed = await Promise.all(
    Array.from({ length: 200 }, (_, i) => speaking(new Client(), "/neznama-stranka/", i % 2 ? "sk" : "en")),
  );
  check(
    "requests at the same time keep to their own language",
    mixed.every(
      (res, i) => langOf(res) === (i % 2 ? "sk" : "en") && res.text.includes(i % 2 ? sk.app_back : "Back to Mochi"),
    ),
  );
  // the router says what its loader data varies by; our own `Vary` must not replace that
  const vary = (await passer.req("/privacy/q-loader-x.y.json")).headers.get("vary") ?? "";
  check(
    "loader data still varies by the page it is for",
    /x-qwik-fullpath/i.test(vary) && /accept-language/i.test(vary),
    vary,
  );
  const skAddress = `posta-${stamp}@example.test`;
  await new Client().req("/api/auth/sign-in/magic-link", {
    json: { email: skAddress, callbackURL: "/" },
    headers: { "accept-language": "sk" },
  });
  await sleep(500);
  check(
    "the sign-in e-mail is in the visitor's language",
    readFileSync(logPath, "utf8").includes(`to=${skAddress} subject=${sk.mail_signin_subject}`),
  );

  console.log("## configuration");
  const unset = spawnSync("node", ["server/entry.fastify.js"], {
    cwd: ROOT,
    env: { ...env, PORT: "3998", DATABASE_URL: "" },
    encoding: "utf8",
    timeout: 5000,
  });
  check(
    "without a required variable the server does not start and names it",
    unset.status === 1 && unset.stderr.includes("DATABASE_URL"),
    JSON.stringify({ status: unset.status, stderr: unset.stderr.slice(0, 200) }),
  );

  const badSession = spawnSync("node", ["server/entry.fastify.js"], {
    cwd: ROOT,
    env: { ...env, PORT: "3998", SESSION_DAYS: "forever" },
    encoding: "utf8",
    timeout: 5000,
  });
  check(
    "with an invalid SESSION_DAYS the server does not start and names it",
    badSession.status === 1 && badSession.stderr.includes("SESSION_DAYS"),
    JSON.stringify({ status: badSession.status, stderr: badSession.stderr.slice(0, 300) }),
  );

  console.log("## shutdown");
  // what a container gets on every deployment. A request is still being received when the signal
  // arrives, on a connection the client then keeps open, as a proxy does.
  const body = JSON.stringify({ email: "late@example.test", callbackURL: "/" });
  const socket = connect(PORT, "127.0.0.1");
  let answer = "";
  socket.on("data", (data) => (answer += data));
  socket.write(
    `POST /api/auth/sign-in/magic-link HTTP/1.1\r\nHost: localhost:${PORT}\r\nOrigin: ${BASE}\r\n` +
      `X-Test-Ip: 10.9.9.9\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n` +
      body.slice(0, 5),
  );
  await sleep(300);
  const exited = new Promise((r) => server.once("exit", (code, signal) => r({ code, signal })));
  server.kill("SIGTERM");
  await sleep(300);
  socket.write(body.slice(5));
  const end = await Promise.race([exited, sleep(5000).then(() => ({ code: "still running" }))]);
  check(
    "SIGTERM lets a running request finish and the server then exits by itself",
    end.code === 0 && answer.startsWith("HTTP/1.1 200"),
    JSON.stringify({ ...end, answer: answer.slice(0, 40) }),
  );
  socket.destroy();
} catch (e) {
  fail++;
  console.log("SCRIPT ERROR", e);
} finally {
  stop();
}
console.log(`\npassed: ${pass}  failed: ${fail}`);
process.exit(fail ? 1 : 0);
