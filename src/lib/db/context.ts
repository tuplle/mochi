import { sql } from "drizzle-orm";
import type { Db } from "./client";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `fn` in a transaction whose RLS identity is `userId` (`null` = anonymous).
 *
 * Every request-scoped database access MUST go through this helper so no route
 * can forget to set the identity. `set_config(..., true)` is the parameterizable
 * equivalent of `SET LOCAL`: the value lives only until the transaction ends,
 * so it can never leak to the next request on a pooled connection.
 *
 * `fn` may run more than once (deadlock retry): database work only.
 */
export async function withUserContext<T>(db: Db, userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (userId !== null && !UUID_RE.test(userId)) {
    throw new Error("withUserContext: userId must be a UUID or null");
  }
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('app.current_user_id', ${userId ?? ""}, true)`);
        return fn(tx);
      });
    } catch (error) {
      // PostgreSQL rolled the deadlock victim back completely, so it can simply run again
      if (attempt === 3 || (error as { cause?: { code?: string } }).cause?.code !== "40P01") throw withoutValues(error);
    }
  }
}

/**
 * Errors end up in the log, and a failed query carries its values (share tokens, e-mail addresses):
 * only the query text, the code and the message are kept.
 */
function withoutValues(error: unknown): unknown {
  const { query, cause } = error as { query?: string; cause?: { code?: string; message?: string } };
  if (!query) return error;
  return new Error(`database query failed: ${query}`, {
    cause: Object.assign(new Error(cause?.message), { code: cause?.code }),
  });
}
