import type { RequestEventBase } from "@qwik.dev/router";
import { expect, test, vi } from "vitest";
import { closeNameCard, currentSession, currentUserId, forwardSetCookies, nameCardClosed } from "./session";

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

test("remembers for a year that this user closed the name card", () => {
  const cookie = jar();
  closeNameCard(event(cookie), "u1");
  expect(cookie.set).toHaveBeenCalledWith("mochi_name_card", "u1", {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: true,
    maxAge: [52, "weeks"],
  });
});

test("does not mark the cookie secure on plain http (local development)", () => {
  const cookie = jar();
  closeNameCard(event(cookie, "http://localhost:5173/"), "u1");
  expect(cookie.set.mock.calls[0][2]).toMatchObject({ secure: false });
});

test("the card stays closed only for the user who closed it: a browser can be shared", () => {
  const cookie = jar();
  cookie.get.mockReturnValue({ value: "u1" });
  expect(nameCardClosed(event(cookie), "u1")).toBe(true);
  expect(nameCardClosed(event(cookie), "u2")).toBe(false);
  expect(cookie.get).toHaveBeenCalledWith("mochi_name_card");
  cookie.get.mockReturnValue(null);
  expect(nameCardClosed(event(cookie), "u1")).toBe(false);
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
