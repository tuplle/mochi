import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { Pool } from "pg";

if (existsSync(".env")) process.loadEnvFile();

export interface TestUrls {
  app: string; // mochi_app (RLS applies)
  auth: string; // mochi_auth (Better Auth)
  migrator: string; // mochi_owner (schema owner, bypasses RLS, used for seeding/inspection)
}

/** Connection strings of the throw-away `mochi_test` database. Refuses to run against anything else. */
export function testUrls(): TestUrls {
  const app = process.env.DATABASE_URL_TEST;
  const auth = process.env.DATABASE_URL_TEST_AUTH;
  const migrator = process.env.DATABASE_URL_TEST_MIGRATOR;
  if (!app || !auth || !migrator) {
    throw new Error(
      "DATABASE_URL_TEST, DATABASE_URL_TEST_AUTH and DATABASE_URL_TEST_MIGRATOR must be set (see .env.example)",
    );
  }
  if (![app, auth, migrator].every((u) => u.endsWith("/mochi_test"))) {
    throw new Error("refusing to run: test URLs must point at the mochi_test database");
  }
  return { app, auth, migrator };
}

/** Wipes `mochi_test` and applies all migrations. Test files must not run in parallel (`--no-file-parallelism`). */
export async function resetTestDb(migratorUrl: string) {
  const owner = new Pool({ connectionString: migratorUrl });
  try {
    await owner.query("DROP SCHEMA IF EXISTS drizzle CASCADE");
    await owner.query("DROP SCHEMA IF EXISTS public CASCADE");
    await owner.query("CREATE SCHEMA public");
  } finally {
    await owner.end();
  }
  execFileSync("npx", ["drizzle-kit", "migrate"], {
    env: { ...process.env, DATABASE_URL_MIGRATOR: migratorUrl },
    stdio: "pipe",
  });
}
