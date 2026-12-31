import { describe, expect, it } from "vitest";
import { decideLocale, fromAcceptLanguage, isLocale, toLocale, type LocaleDecision, type LocaleInput } from "./locale";

describe("fromAcceptLanguage", () => {
  it.each([
    ["sk-SK,sk;q=0.9,en;q=0.8", "sk"],
    ["en-US,sk;q=0.9", "en"],
    ["en;q=0.2,sk;q=0.8", "sk"],
    ["cs,sk;q=0.8,en;q=0.5", "sk"],
    ["SK-sk", "sk"],
    ["cs, sk;q=0.5", "sk"],
    ["sk;level=1;q=0.8,en;q=0.5", "sk"],
  ])("picks the best supported language of %s", (header, expected) => {
    expect(fromAcceptLanguage(header)).toBe(expected);
  });

  it.each(["cs-CZ,cs;q=0.9", "*", "", ";;q=abc", "sk;q=0", "english", "x".repeat(10000), null, undefined])(
    "finds nothing in %s",
    (header) => {
      expect(fromAcceptLanguage(header)).toBeNull();
    },
  );
});

it("reads only the start of a header longer than any browser sends", () => {
  expect(fromAcceptLanguage(`${"cs,".repeat(400)}sk`)).toBeNull();
});

it("knows only English and Slovak", () => {
  expect([isLocale("en"), isLocale("sk"), isLocale("de"), isLocale(null)]).toEqual([true, true, false, false]);
  expect([toLocale("sk"), toLocale("de"), toLocale(undefined)]).toEqual(["sk", "en", "en"]);
});

describe("decideLocale", () => {
  const account = (locale: "en" | "sk" | null, chosen: boolean) => ({ locale, chosen });
  const cases: [string, LocaleInput, LocaleDecision][] = [
    [
      "visitor: the browser's language",
      { account: null, cookie: undefined, acceptLanguage: "sk" },
      { locale: "sk", cookie: null, save: null },
    ],
    [
      "visitor: the cookie beats the browser",
      { account: null, cookie: "en", acceptLanguage: "sk" },
      { locale: "en", cookie: null, save: null },
    ],
    [
      "visitor: a bad cookie counts as none",
      { account: null, cookie: "../x", acceptLanguage: null },
      { locale: "en", cookie: null, save: null },
    ],
    [
      "the account's choice beats cookie and browser",
      { account: account("en", true), cookie: "sk", acceptLanguage: "sk" },
      { locale: "en", cookie: "en", save: null },
    ],
    [
      "a cookie that already says what was chosen is left alone",
      { account: account("sk", true), cookie: "sk", acceptLanguage: "en" },
      { locale: "sk", cookie: null, save: null },
    ],
    [
      "the account's choice is put into a missing cookie",
      { account: account("sk", true), cookie: null, acceptLanguage: "en" },
      { locale: "sk", cookie: "sk", save: null },
    ],
    [
      "a cookie chosen while signed out becomes the account's choice",
      { account: account(null, false), cookie: "sk", acceptLanguage: "en" },
      { locale: "sk", cookie: null, save: { locale: "sk", chosen: true } },
    ],
    [
      "the browser's language is remembered for e-mails",
      { account: account(null, false), cookie: null, acceptLanguage: "sk" },
      { locale: "sk", cookie: null, save: { locale: "sk", chosen: false } },
    ],
    [
      "nothing is written when nothing changed",
      { account: account("sk", false), cookie: null, acceptLanguage: "sk" },
      { locale: "sk", cookie: null, save: null },
    ],
    [
      "a changed browser language is remembered",
      { account: account("sk", false), cookie: null, acceptLanguage: "en" },
      { locale: "en", cookie: null, save: { locale: "en", chosen: false } },
    ],
  ];

  it.each(cases)("%s", (_, input, expected) => {
    expect(decideLocale(input)).toEqual(expected);
  });
});
