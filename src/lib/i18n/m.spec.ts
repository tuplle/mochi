import { withLocale } from "@qwik.dev/core";
import { expect, it } from "vitest";
import { currentLocale, m } from "./m";

it("speaks the language of the request, English outside one", async () => {
  expect([currentLocale(), m.app_back()]).toEqual(["en", "Back to Mochi"]);
  await withLocale("sk", async () => {
    await Promise.resolve();
    expect([currentLocale(), m.app_back()]).toEqual(["sk", "Späť do Mochi"]);
  });
  expect(m.app_back()).toBe("Back to Mochi");
});

it("can be asked for another language", () => {
  expect(m.app_back({}, { locale: "sk" })).toBe("Späť do Mochi");
});

it("keeps two requests apart", async () => {
  const run = (locale: "en" | "sk") =>
    withLocale(locale, async () => {
      await new Promise((resolve) => setTimeout(resolve, locale === "sk" ? 5 : 1));
      return m.app_back();
    });
  expect(await Promise.all([run("sk"), run("en")])).toEqual(["Späť do Mochi", "Back to Mochi"]);
});
