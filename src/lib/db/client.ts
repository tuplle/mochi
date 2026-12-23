import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/**
 * Creates a Drizzle client for the given connection string.
 *
 * The application must connect as `mochi_app` (non-owner, non-superuser) so
 * Row-Level Security applies. Never pass the migrator URL here.
 */
export function createDb(connectionString: string) {
  const pool = new Pool({ connectionString });
  // an idle connection dies on a database restart; unhandled, that event kills the process
  pool.on("error", (error) => console.error("database connection lost (app):", error.message));
  const db = drizzle({ client: pool });
  return { db, pool };
}

export type Db = ReturnType<typeof createDb>["db"];
