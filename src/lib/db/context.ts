import { sql } from "drizzle-orm";
import type { Db } from "./client";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `fn` in a transaction whose RLS identity is `userId` (`null` = anonymous).
 *
 * Every request-scoped database access MUST go through this helper so no route
 * can forget to set the identity. `set_config(..., true)` is the parameterizable
 * equivalent of `SET LOCAL`: the value lives only until the transaction ends,
 * so it can never leak to the next request on a pooled connection.
 */
export async function withUserContext<T>(
  db: Db,
  userId: string | null,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (userId !== null && !UUID_RE.test(userId)) {
    throw new Error("withUserContext: userId must be a UUID or null");
  }
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.current_user_id', ${userId ?? ""}, true)`,
    );
    return fn(tx);
  });
}
