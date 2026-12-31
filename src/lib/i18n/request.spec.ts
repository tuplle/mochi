import type { RequestEvent } from "@qwik.dev/router";
import { getLocale } from "@qwik.dev/core";
import { afterEach, expect, it, vi } from "vitest";
import { applyRequestLocale } from "./request";

const event = ({ user, cookie, accept }: { user?: object; cookie?: string; accept?: string } = {}) => {
  let during: string | undefined;
  const ev = {
    sharedMap: new Map(user ? [["session", { user }]] : []),
    cookie: { get: vi.fn(() => (cookie ? { value: cookie } : null)), set: vi.fn() },
    request: { headers: new Headers(accept ? { "accept-language": accept } : {}) },
    url: new URL("https://mochi.example/"),
    locale: vi.fn(),
    next: vi.fn(async () => {
      during = getLocale("none");
    }),
  };
  return { ev, run: (save = vi.fn()) => applyRequestLocale(ev as unknown as RequestEvent, save), during: () => during };
};

afterEach(() => vi.restoreAllMocks());

it("runs the rest of the request in the visitor's language and writes nothing", async () => {
  const { ev, run, during } = event({ accept: "sk" });
  const save = vi.fn();
  const log = vi.spyOn(console, "error");
  await run(save);
  expect(log).not.toHaveBeenCalled();
  expect(during()).toBe("sk");
  expect(ev.locale).toHaveBeenCalledWith("sk");
  expect(ev.cookie.set).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it("puts the account's choice into the cookie", async () => {
  const { ev, run, during } = event({ user: { id: "u1", locale: "sk", localeChosen: true }, cookie: "en" });
  await run();
  expect(during()).toBe("sk");
  expect(ev.cookie.set).toHaveBeenCalledWith("locale", "sk", {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: true,
    maxAge: [52, "weeks"],
  });
});

it("does not mark the cookie secure on plain http (local development)", async () => {
  const { ev, run } = event({ user: { id: "u1", locale: "sk", localeChosen: true } });
  ev.url = new URL("http://localhost:5173/");
  await run();
  expect(ev.cookie.set).toHaveBeenCalledWith("locale", "sk", expect.objectContaining({ secure: false }));
});

it("remembers the browser's language on the account", async () => {
  const save = vi.fn();
  await event({ user: { id: "u1", locale: null, localeChosen: false }, accept: "sk" }).run(save);
  expect(save).toHaveBeenCalledWith("u1", "sk", false);
});

it("follows the browser while nobody has chosen, and writes only what changed", async () => {
  const log = vi.spyOn(console, "error");
  const changed = vi.fn();
  await event({ user: { id: "u1", locale: "sk", localeChosen: false }, accept: "en" }).run(changed);
  expect(changed).toHaveBeenCalledWith("u1", "en", false);
  const same = vi.fn();
  await event({ user: { id: "u1", locale: "sk", localeChosen: false }, accept: "sk" }).run(same);
  expect(same).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});

it("still answers in the right language when the account cannot be written", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { ev, run, during } = event({ user: { id: "u1", locale: null, localeChosen: false }, accept: "sk" });
  await run(vi.fn().mockRejectedValue(new Error("database is gone")));
  expect(ev.next).toHaveBeenCalled();
  expect(during()).toBe("sk");
  expect(log).toHaveBeenCalledWith("saving the language failed:", "database is gone");
});
