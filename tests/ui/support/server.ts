/**
 * The built app as the tests run it: one process per Playwright worker, on the
 * throw-away `mochi_test` database. No Mailtrap token is configured, so e-mails
 * are printed to the log, which is where sign-in links are read from.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

const TEST_URLS = ["DATABASE_URL_TEST", "DATABASE_URL_TEST_AUTH", "DATABASE_URL_TEST_MIGRATOR"];
// in both languages
const SIGN_IN_SUBJECT = /subject=(?:Your Mochi sign-in link|Tvoj prihlasovací odkaz do Mochi)/;

/** The environment of the tests, with `.env` loaded; refuses anything but `mochi_test`. */
export function testEnv(): NodeJS.ProcessEnv {
  if (existsSync(`${ROOT}.env`)) process.loadEnvFile(`${ROOT}.env`);
  for (const key of TEST_URLS) {
    if (!process.env[key]?.endsWith("/mochi_test")) throw new Error(`${key} must point at mochi_test`);
  }
  return { ...process.env };
}

export interface AppServer {
  baseURL: string;
  /** The sign-in link sent to `email` that no earlier call has returned. */
  waitForSignInLink(email: string): Promise<string>;
  /** The last e-mail to `to` that matches, as logged; waits until there is one. */
  mail(to: string, matching: RegExp): Promise<string>;
  /** Sign-in e-mails of the running process: the app caps them at 100 an hour. */
  signInMailCount(): number;
  restart(): Promise<void>;
  stop(): Promise<void>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(what: string, find: () => T | undefined): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const found = find();
    if (found !== undefined) return found;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

export async function startServer(parallelIndex: number): Promise<AppServer> {
  // 3996-3998 belong to tests/e2e/smoke.mjs
  const port = 4100 + parallelIndex;
  const baseURL = `http://localhost:${port}`;
  const env = testEnv();
  Object.assign(env, {
    PORT: String(port),
    HOST: "127.0.0.1",
    BETTER_AUTH_URL: baseURL,
    DATABASE_URL: env.DATABASE_URL_TEST,
    DATABASE_URL_AUTH: env.DATABASE_URL_TEST_AUTH,
    MAILTRAP_API_TOKEN: "",
    GOOGLE_CLIENT_ID: "",
    GITHUB_CLIENT_ID: "",
    // as behind a proxy: every browser context gets its own address, and so its own limits
    CLIENT_IP_HEADER: "x-test-ip",
    NODE_ENV: "development", // the only mode in which a sign-in link is logged
  });

  const logFile = `${ROOT}test-results/server-${parallelIndex}.log`;
  mkdirSync(`${ROOT}test-results`, { recursive: true });

  let child: ChildProcess | undefined;
  let log = "";
  const read = new Map<string, number>();
  const answers = () => fetch(`${baseURL}/robots.txt`).then(Boolean, () => false);
  const mails = (to: string) => log.split("[mail:dev] ").filter((m) => m.startsWith(`to=${to} `));

  const start = async () => {
    // a server left over from an interrupted run would answer in place of the new one
    if (await answers()) throw new Error(`port ${port} is already in use`);
    log = "";
    read.clear();
    child = spawn("node", ["server/entry.fastify.js"], { cwd: ROOT, env });
    for (const stream of [child.stdout!, child.stderr!]) {
      stream.setEncoding("utf8");
      stream.on("data", (chunk: string) => {
        log += chunk;
        appendFileSync(logFile, chunk);
      });
    }
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error(`the server stopped:\n${log}`);
      if (await answers()) return;
      await sleep(100);
    }
    throw new Error(`the server did not answer:\n${log}`);
  };

  const stop = async () => {
    const running = child;
    if (!running || running.exitCode !== null) return;
    const exited = new Promise((resolve) => running.once("exit", resolve));
    running.kill("SIGTERM");
    const force = setTimeout(() => running.kill("SIGKILL"), 5000);
    await exited;
    clearTimeout(force);
  };

  await start();

  return {
    baseURL,
    async waitForSignInLink(email) {
      const seen = read.get(email) ?? 0;
      const link = await waitFor(`a sign-in link for ${email}`, () => {
        const links = mails(email).flatMap((m) => m.match(/http\S*magic-link\/verify\S*/)?.[0] ?? []);
        return links[seen];
      });
      read.set(email, seen + 1);
      return link;
    },
    mail: (to, matching) =>
      waitFor(`an e-mail to ${to} matching ${matching}`, () =>
        mails(to)
          .filter((m) => matching.test(m))
          .at(-1),
      ),
    signInMailCount: () => log.split(SIGN_IN_SUBJECT).length - 1,
    async restart() {
      await stop();
      await start();
    },
    stop,
  };
}
