import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { ROOT, testEnv } from "./server";

export default function globalSetup() {
  if (!existsSync(`${ROOT}server/entry.fastify.js`)) {
    throw new Error("server/entry.fastify.js not found: run `pnpm build` first");
  }
  const env = testEnv();
  execFileSync("pnpm", ["exec", "drizzle-kit", "migrate"], {
    cwd: ROOT,
    env: { ...env, DATABASE_URL_MIGRATOR: env.DATABASE_URL_TEST_MIGRATOR },
    stdio: "pipe",
  });
}
