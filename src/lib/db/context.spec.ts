import { DrizzleQueryError } from "drizzle-orm/errors";
import { expect, test, vi } from "vitest";
import type { Db } from "./client";
import { withUserContext } from "./context";

// whatever is thrown ends up in the log, and query values hold share tokens and e-mail addresses
test("a failed query is rethrown without its values, keeping what the services read", async () => {
  const cause = Object.assign(new Error('duplicate key value violates unique constraint "uq_x"'), {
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

/** A database whose transactions fail with the given errors first, then succeed. */
const flaky = (...errors: unknown[]) => {
  const transaction = vi.fn(async (run: (tx: unknown) => unknown) => {
    const error = errors.shift();
    if (error) throw error;
    return run({ execute: async () => {} });
  });
  return { db: { transaction } as unknown as Db, transaction };
};
const pgFailure = (code: string) =>
  new DrizzleQueryError("delete from x", [], Object.assign(new Error(code), { code }));

test("runs a deadlock victim again, three times at most", async () => {
  const twice = flaky(pgFailure("40P01"), pgFailure("40P01"));
  await expect(withUserContext(twice.db, null, async () => "done")).resolves.toBe("done");
  expect(twice.transaction).toHaveBeenCalledTimes(3);

  const always = flaky(pgFailure("40P01"), pgFailure("40P01"), pgFailure("40P01"), pgFailure("40P01"));
  await expect(withUserContext(always.db, null, async () => "done")).rejects.toMatchObject({
    cause: { code: "40P01" },
  });
  expect(always.transaction).toHaveBeenCalledTimes(3);
});

test("does not repeat any other failure, and passes on errors that are not queries", async () => {
  const conflict = flaky(pgFailure("23505"));
  await expect(withUserContext(conflict.db, null, async () => "done")).rejects.toMatchObject({
    cause: { code: "23505" },
  });
  expect(conflict.transaction).toHaveBeenCalledTimes(1);

  const own = new Error("thrown by the caller");
  await expect(withUserContext(flaky(own).db, null, async () => "done")).rejects.toBe(own);
});

test("refuses an identity that is not a UUID before touching the database", async () => {
  const { db, transaction } = flaky();
  for (const id of [
    "",
    "1",
    "00000000-0000-0000-0000-00000000000",
    "x00000000-0000-0000-0000-000000000000",
    "00000000-0000-0000-0000-000000000000x",
  ])
    await expect(
      withUserContext(db, id, async () => {}),
      id,
    ).rejects.toThrow("userId must be a UUID or null");
  expect(transaction).not.toHaveBeenCalled();
});

test("a failed query without a cause is still rethrown without its values", async () => {
  const failure = Object.assign(new Error("boom"), { query: "select f($1)" });
  const db = { transaction: () => Promise.reject(failure) } as unknown as Db;
  await expect(withUserContext(db, null, async () => {})).rejects.toThrow("database query failed: select f($1)");
});
