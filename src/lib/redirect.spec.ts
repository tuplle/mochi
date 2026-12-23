import { expect, test } from "vitest";
import { safeRedirectPath } from "./redirect";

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
