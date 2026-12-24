import { describe, expect, it } from "vitest";
import { rateLimiter } from "./rate-limit";

describe("rateLimiter", () => {
  it("allows `max` calls per key in a window, then refuses until the window is over", () => {
    const allow = rateLimiter(2, 1000);
    expect([allow("a", 0), allow("a", 10), allow("a", 999)]).toEqual([true, true, false]);
    expect(allow("b", 999)).toBe(true);
    expect([allow("a", 1000), allow("a", 1001), allow("a", 1002)]).toEqual([true, true, false]);
  });

  it("forgets keys whose window is over", () => {
    const allow = rateLimiter(1, 1000);
    allow("old", 0);
    allow("new", 2000);
    expect(allow.size()).toBe(1);
  });
});
