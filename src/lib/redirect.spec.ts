import { expect, test } from "vitest";
import { invitePath, safeRedirectPath } from "./redirect";

test("keeps a path on this site, with query and hash", () => {
  expect(safeRedirectPath("/lists/1/?a=b#c")).toBe("/lists/1/?a=b#c");
});

test("falls back for anything that could leave the site", () => {
  for (const value of [
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/..//evil.example",
    "/.//evil.example",
    "/%2e%2e//evil.example",
    "/a/..//evil.example",
    "lists/",
    undefined,
  ]) {
    expect(safeRedirectPath(value), String(value)).toBe("/");
  }
});

const token = "Ab3_-" + "x".repeat(38);
const here = "https://mochi.example";

test("turns a pasted share link or token into the invitation path", () => {
  for (const value of [
    `${here}/join/${token}`,
    `${here}/join/${token}/`,
    `  ${here}/join/${token}\n`,
    `HTTPS://MOCHI.EXAMPLE/join/${token}`,
    `${here}/join/${token}?utm_source=chat#top`,
    `mochi.example/join/${token}`,
    `/join/${token}`,
    token,
  ])
    expect(invitePath(value, here), String(value)).toBe(`/join/${token}/`);
});

test("refuses other sites, other pages and junk", () => {
  for (const value of [
    `https://evil.example/join/${token}`,
    `http://mochi.example/join/${token}`,
    `${here}.evil.example/join/${token}`,
    `evil.example/join/${token}`,
    `${here}/lists/${token}`,
    `${here}/join/${token}/more`,
    `${here}/join/short`,
    "hello",
    "https://",
    "",
    undefined,
  ])
    expect(invitePath(value, here), String(value)).toBeNull();
});
