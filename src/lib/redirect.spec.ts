import { expect, test } from "vitest";
import { invitePath, loginUrl, safeRedirectPath } from "./redirect";

test("keeps a path on this site, with query and hash", () => {
  expect(safeRedirectPath("/lists/1/?a=b#c")).toBe("/lists/1/?a=b#c");
  expect(safeRedirectPath("/lists//")).toBe("/lists//");
});

test("falls back for anything that could leave the site", () => {
  for (const value of [
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "//placeholder.invalid/x",
    "/lists/\n1",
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

test("the sign-in link carries only a safe return path", () => {
  expect(loginUrl("/lists/1/?a=b")).toBe("/login/?redirectTo=%2Flists%2F1%2F%3Fa%3Db");
  expect(loginUrl("https://evil.example/")).toBe("/login/?redirectTo=%2F");
});

test("accepts a plain http link when the site itself runs on http (local development)", () => {
  expect(invitePath(`http://localhost:5173/join/${token}`, "http://localhost:5173")).toBe(`/join/${token}/`);
});
