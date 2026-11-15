import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { relations } from "../../../drizzle/relations";

/**
 * Creates a Drizzle client for the given connection string.
 *
 * The application must connect as `mochi_app` (non-owner, non-superuser) so
 * Row-Level Security applies. Never pass the migrator URL here.
 */
export function createDb(connectionString: string) {
  const pool = new Pool({ connectionString });
  const db = drizzle({ client: pool, relations });
  return { db, pool };
}

export type Db = ReturnType<typeof createDb>["db"];
