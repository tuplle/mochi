import { describe, expect, it } from "vitest";
import { formatDay, formatInstantDay } from "./format-day";

describe("formatDay", () => {
  it("writes the day out in British English", () => {
    expect(formatDay("2026-12-31")).toBe("31 December 2026");
    expect(formatDay("2027-06-01")).toBe("1 June 2027");
  });

  it("writes it out in Slovak", () => {
    expect(formatDay("2026-12-31", "sk")).toBe("31. decembra 2026");
    expect(formatDay("2027-06-01", "sk")).toBe("1. júna 2027");
  });

  it("names the day of a moment, in the server's time zone", () => {
    expect(formatInstantDay("2027-06-01T12:00:00Z", "en")).toBe("1 June 2027");
    expect(formatInstantDay("2027-06-01T12:00:00Z", "sk")).toBe("1. júna 2027");
  });
});
