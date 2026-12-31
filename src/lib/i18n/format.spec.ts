import { withLocale } from "@qwik.dev/core";
import { describe, expect, it } from "vitest";
import { formatPercent, formatPrice, personName, priceForInput } from "./format";

describe("formatPrice", () => {
  it.each([
    ["499.00", "€499.00", "499,00\u00a0€"],
    ["89.90", "€89.90", "89,90\u00a0€"],
    ["1499.00", "€1,499.00", "1\u00a0499,00\u00a0€"],
    ["99999999.99", "€99,999,999.99", "99\u00a0999\u00a0999,99\u00a0€"],
    ["5", "€5.00", "5,00\u00a0€"],
  ])("writes %s as %s and %s", (price, english, slovak) => {
    expect(formatPrice(price, "en")).toBe(english);
    expect(formatPrice(price, "sk")).toBe(slovak);
  });

  it("follows the language of the request", async () => {
    await withLocale("sk", async () => expect(formatPrice("5")).toBe("5,00\u00a0€"));
    expect(formatPrice("5")).toBe("€5.00");
  });
});

describe("priceForInput", () => {
  it("puts the saved price into a field as each language types it", () => {
    expect(priceForInput("89.90", "sk")).toBe("89,90");
    expect(priceForInput("89.90", "en")).toBe("89.90");
    expect(priceForInput(null, "sk")).toBeNull();
  });
});

describe("formatPercent", () => {
  it.each([
    [100, "100%", "100\u00a0%"],
    [33.33, "33.33%", "33,33\u00a0%"],
    [33.34, "33.34%", "33,34\u00a0%"],
    [50, "50%", "50\u00a0%"],
  ])("writes %s as %s and %s", (share, english, slovak) => {
    expect(formatPercent(share, "en")).toBe(english);
    expect(formatPercent(share, "sk")).toBe(slovak);
  });
});

describe("personName", () => {
  it("translates the names the app made up, not the ones people chose", () => {
    expect([personName("Deleted user", "sk"), personName(null, "sk")]).toEqual(["Zmazaný účet", "Niekto"]);
    expect([personName("Deleted user", "en"), personName(null, "en")]).toEqual(["Deleted user", "Someone"]);
    expect(personName("Jana", "sk")).toBe("Jana");
  });
});
