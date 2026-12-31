import type { RequestEventBase } from "@qwik.dev/router";
import { expect, test, vi } from "vitest";
import { currentSession, currentUserId, forwardSetCookies } from "./session";

const withSession = (session: unknown) => ({ sharedMap: new Map(session ? [["session", session]] : []) });
const jar = () => ({ set: vi.fn(), get: vi.fn() });
const event = (cookie: ReturnType<typeof jar>, url = "https://mochi.example/") =>
  ({ cookie, url: new URL(url) }) as unknown as RequestEventBase;

test("reads the identity the auth plugin resolved", () => {
  const session = { user: { id: "u1" }, session: {} };
  expect(currentSession(withSession(session))).toBe(session);
  expect(currentUserId(withSession(session))).toBe("u1");
});

test("is nobody when no session was resolved", () => {
  expect(currentSession(withSession(null))).toBeNull();
  expect(currentUserId(withSession(null))).toBeNull();
});

test("forwards every Set-Cookie header through Qwik's cookie jar", () => {
  const cookie = jar();
  const headers = new Headers();
  headers.append("set-cookie", "a=1; Path=/");
  headers.append("set-cookie", "b=2; HttpOnly");
  forwardSetCookies(event(cookie), headers);
  expect(cookie.set.mock.calls).toEqual([
    ["a", "1", { path: "/" }],
    ["b", "2", { httpOnly: true }],
  ]);
});
