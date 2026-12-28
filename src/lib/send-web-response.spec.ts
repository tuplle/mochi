import type { RequestEventCommon } from "@qwik.dev/router";
import { expect, test, vi } from "vitest";
import { sendWebResponse } from "./send-web-response";

test("copies status, headers and body, and sets cookies through the jar, never as raw headers", async () => {
  const ev = { status: vi.fn(), headers: new Headers(), cookie: { set: vi.fn() }, send: vi.fn(() => "sent") };
  const response = new Response("hello", { status: 302, headers: { location: "/lists/" } });
  response.headers.append("set-cookie", "a=1; Path=/");
  response.headers.append("set-cookie", "b=2; Secure");

  const result = await sendWebResponse(ev as unknown as RequestEventCommon, response);

  expect(result).toBe("sent");
  expect(ev.status).toHaveBeenCalledWith(302);
  expect(ev.headers.get("location")).toBe("/lists/");
  expect(ev.headers.getSetCookie()).toEqual([]);
  expect(ev.cookie.set.mock.calls).toEqual([
    ["a", "1", { path: "/" }],
    ["b", "2", { secure: true }],
  ]);
  expect(ev.send).toHaveBeenCalledWith(302, new TextEncoder().encode("hello"));
});
