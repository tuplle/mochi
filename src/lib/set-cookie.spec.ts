import { expect, test } from "vitest";
import { parseSetCookie } from "./set-cookie";

test("parses a Better Auth session cookie without touching the value", () => {
  const c = parseSetCookie(
    "better-auth.session_token=abc.def%2B%3D; Max-Age=2592000; Path=/; HttpOnly; SameSite=Lax",
  );
  expect(c).toEqual({
    name: "better-auth.session_token",
    value: "abc.def%2B%3D", // still URL-encoded: Qwik must not encode it a second time
    options: { maxAge: 2592000, path: "/", httpOnly: true, sameSite: "lax" },
  });
});

test("parses a deletion cookie", () => {
  expect(parseSetCookie("better-auth.session_data=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax")).toEqual({
    name: "better-auth.session_data",
    value: "",
    options: { maxAge: 0, path: "/", httpOnly: true, sameSite: "lax" },
  });
});

test("keeps '=' inside the value and reads Secure, Domain, Expires, SameSite=None", () => {
  const c = parseSetCookie(
    "__Secure-x=a=b==; Domain=example.com; Secure; Expires=Wed, 21 Oct 2037 07:28:00 GMT; SameSite=None",
  );
  expect(c?.value).toBe("a=b==");
  expect(c?.options).toMatchObject({ domain: "example.com", secure: true, sameSite: "none" });
  expect(c?.options.expires?.toISOString()).toBe("2037-10-21T07:28:00.000Z");
});

test("rejects garbage", () => {
  expect(parseSetCookie("")).toBeNull();
  expect(parseSetCookie("novalue")).toBeNull();
  expect(parseSetCookie("=x")).toBeNull();
});
