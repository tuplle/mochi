import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { Pool, type QueryResult } from "pg";

if (existsSync(".env")) process.loadEnvFile();

// Parallel mutation testing: every run gets its own database (tests/helpers/mutation-run.sh), or they would
// wipe each other's.
const slot = process.env.TEST_DB_SLOT;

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
  if (!slot) return { app, auth, migrator };
  return { app: `${app}_${slot}`, auth: `${auth}_${slot}`, migrator: `${migrator}_${slot}` };
}

/** Creates the slot's database like docker/postgres/init does `mochi_test`; only the superuser may. */
async function createSlotDb(migratorUrl: string) {
  const url = new URL(migratorUrl);
  const name = url.pathname.slice(1);
  if (!/^mochi_test_\d+$/.test(name)) throw new Error(`refusing to create the database ${name}`);
  url.username = "mochi_admin";
  url.password = process.env.POSTGRES_PASSWORD ?? "";
  url.pathname = "/postgres";
  const admin = new Pool({ connectionString: url.toString() });
  try {
    const { rowCount } = await admin.query("select 1 from pg_database where datname = $1", [name]);
    if (rowCount) return;
    await admin.query(`CREATE DATABASE ${name} OWNER mochi_owner`);
    await admin.query(`REVOKE ALL ON DATABASE ${name} FROM PUBLIC`);
    await admin.query(`GRANT CONNECT ON DATABASE ${name} TO mochi_app, mochi_auth`);
  } finally {
    await admin.end();
  }
}

/** What `tx.execute` resolves to with the `pg` driver (Drizzle types it as one result or several). */
export const pgResult = (res: unknown) => res as QueryResult<Record<string, unknown>>;

/** Wipes `mochi_test` and applies all migrations. Test files must not run in parallel (`--no-file-parallelism`). */
export async function resetTestDb(migratorUrl: string) {
  if (slot) await createSlotDb(migratorUrl);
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
