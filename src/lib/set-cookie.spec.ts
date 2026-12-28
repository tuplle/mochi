import { expect, test, vi } from "vitest";
import { applySetCookies, parseSetCookie } from "./set-cookie";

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

test("ignores the spaces around names, values and attributes", () => {
  expect(parseSetCookie("  a =1 ; Path = /x ; SameSite= Strict ")).toEqual({
    name: "a",
    value: "1",
    options: { path: "/x", sameSite: "strict" },
  });
});

test("leaves out attribute values it cannot read", () => {
  expect(parseSetCookie("a=1; Max-Age=soon; Expires=never; SameSite=sometimes; Priority=High")?.options).toEqual({});
});

test("sets only the headers that are cookies", () => {
  const set = vi.fn();
  applySetCookies({ cookie: { set } } as never, ["garbage", "a=1"]);
  expect(set.mock.calls).toEqual([["a", "1", {}]]);
});
