import { describe, expect, it } from "vitest";
import { formatDay } from "./format-day";

describe("formatDay", () => {
  it("writes the day out in British English", () => {
    expect(formatDay("2026-12-31")).toBe("31 December 2026");
    expect(formatDay("2027-06-01")).toBe("1 June 2027");
  });
});
