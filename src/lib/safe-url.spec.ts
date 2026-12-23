import { expect, test } from "vitest";
import { safeUrl } from "./safe-url";

test("hides share tokens and sign-in tokens", () => {
  expect(safeUrl("/join/SECRET/")).toBe("/join/***/");
  expect(safeUrl("/join/SECRET/q-loader-abc.json?x=1")).toBe("/join/***/q-loader-abc.json");
  expect(safeUrl("/api/auth/magic-link/verify?token=SECRET")).toBe("/api/auth/magic-link/verify");
  expect(safeUrl("/login/?redirectTo=%2Fjoin%2FSECRET%2F")).toBe("/login/");
  expect(safeUrl("/lists/1/")).toBe("/lists/1/");
});
