import { DrizzleQueryError } from "drizzle-orm/errors";
import { expect, test } from "vitest";
import type { Db } from "./client";
import { withUserContext } from "./context";

// whatever is thrown ends up in the log, and query values hold share tokens and e-mail addresses
test("a failed query is rethrown without its values, keeping what the services read", async () => {
  const cause = Object.assign(new Error("duplicate key value violates unique constraint \"uq_x\""), {
    code: "23505",
    detail: "Key (token)=(secret-token) already exists.",
  });
  const failure = new DrizzleQueryError("select * from f($1)", ["secret-token"], cause);
  const db = { transaction: () => Promise.reject(failure) } as unknown as Db;

  const error = (await withUserContext(db, null, async () => {}).catch((e: unknown) => e)) as Error & {
    cause: { code: string; message: string };
  };

  expect(error.message).toBe("database query failed: select * from f($1)");
  expect(error.cause).toMatchObject({ code: "23505", message: cause.message });
  const logged = JSON.stringify([error.message, error.stack, { ...error }, error.cause.message, { ...error.cause }]);
  expect(logged).not.toContain("secret-token");
});
