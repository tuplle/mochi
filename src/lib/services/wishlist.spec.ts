/**
 * The parts of the services that need no database: cleaning of form values, what
 * a database error becomes for the user, and junk turned away before a query.
 */
import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import type { Db } from "../db/client";
import { UserError, acceptShare, cleanDay, cleanText, cleanUrl, createList, publicListByToken } from "./wishlist";

test("cleanText reads every kind of line break as one and cuts at the limit", () => {
  expect(cleanText("a\r\nb\rc", 10)).toBe("a\nb\nc");
  expect(cleanText("  abcdef  ", 3)).toBe("abc");
  expect(cleanText("   ", 3)).toBeNull();
  expect(cleanText(42, 3)).toBeNull();
});

test("cleanUrl takes plain http and https, and ignores the spaces around a pasted link", () => {
  expect(cleanUrl("http://shop.example/bike")).toBe("http://shop.example/bike");
  const longest = `https://shop.example/${"a".repeat(8000 - "https://shop.example/".length)}`;
  expect(cleanUrl(`  ${longest}  `)).toBe(longest);
});

test("cleanUrl never shortens a link: over 8000 characters, before or after encoding, it is refused", () => {
  const prefix = "https://shop.example/";
  expect(cleanUrl(prefix + "a".repeat(8000 - prefix.length))).toHaveLength(8000);
  expect(cleanUrl(prefix + "a".repeat(8001 - prefix.length))).toBeNull();
  // grows when encoded
  expect(cleanUrl(prefix + "ä".repeat(3000))).toBeNull();
  // shrinks when normalized, but what was sent is too long
  expect(cleanUrl(prefix + "a/../".repeat(2000))).toBeNull();
});

test("cleanDay takes a calendar day or nothing", () => {
  expect(cleanDay("2027-06-12")).toBe("2027-06-12");
  expect(cleanDay("")).toBeNull();
  for (const value of ["2027-02-30", "12.06.2027", "2027-6-1", "1899-01-01"])
    expect(() => cleanDay(value), value).toThrow(UserError);
});

/** A database whose every transaction fails the way PostgreSQL would. */
const failing = (code: string, message: string) =>
  ({
    transaction: () => Promise.reject(Object.assign(new Error("query failed"), { cause: { code, message } })),
  }) as unknown as Db;
const raised = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => ({ userError: e instanceof UserError, message: (e as Error).message }),
  );

test.each([
  ["23505", 'violates "uq_one_active_reservation_per_item"', "Someone has just reserved this item."],
  ["23505", 'violates "uq_list_shares_list_user"', "That already exists."],
  ["23503", "violates foreign key constraint", "That is no longer there."],
  ["42501", "permission denied for table lists", "You are not allowed to do that."],
  ["XX000", "new row violates row-level security policy", "You are not allowed to do that."],
  // a message nobody wrote a text for is not shown (see db-messages.spec.ts)
  ["P0001", "a rule of the database", "Something went wrong. Try again."],
  ["P0002", "list not found", "list not found"],
])("database error %s (%s) is shown as: %s", async (code, message, shown) => {
  expect(await raised(createList(failing(code, message), randomUUID(), { title: "x" }))).toEqual({
    userError: true,
    message: shown,
  });
});

test("any other database error stays a server error", async () => {
  // the same words as a reservation conflict, but not that error
  const error = failing("23514", 'violates "uq_one_active_reservation_per_item"');
  expect(await raised(createList(error, randomUUID(), { title: "x" }))).toMatchObject({ userError: false });
});

test("accepting a link names only what is wrong with the link itself", async () => {
  const accept = (message: string) => raised(acceptShare(failing("P0001", message), randomUUID(), "token"));
  expect(await accept("owner of the list")).toMatchObject({ message: "This is your own list." });
  expect(await accept("invalid share token")).toMatchObject({ message: "This link is not valid any more." });
  expect(await accept("you are no longer on this list")).toMatchObject({ message: "you are no longer on this list" });
});

test("an empty or overlong token never reaches the database", async () => {
  const transaction = vi.fn(() => Promise.resolve(null));
  const db = { transaction } as unknown as Db;
  expect(await publicListByToken(db, "")).toBeNull();
  expect(await publicListByToken(db, "a".repeat(201))).toBeNull();
  expect(transaction).not.toHaveBeenCalled();
  await publicListByToken(db, "a".repeat(200));
  expect(transaction).toHaveBeenCalledOnce();
});
