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

  it("sweeps once per window, the moment one is over", () => {
    const allow = rateLimiter(1, 1000);
    allow("a", 0);
    allow("b", 500);
    allow("c", 1000); // a's window ends exactly now: swept
    expect(allow.size()).toBe(2);
    allow("d", 1600); // b's is over too, but the next sweep is due at 2000
    expect(allow.size()).toBe(3);
  });

  it("a sweep keeps the windows that are still running", () => {
    const allow = rateLimiter(1, 1000);
    allow("x", 0);
    allow("a", 500);
    allow("y", 1000);
    expect(allow("a", 1100)).toBe(false);
  });

  it("starts a new window at the moment the old one ends, without waiting for a sweep", () => {
    const allow = rateLimiter(1, 1000);
    allow("x", 0);
    allow("a", 500);
    allow("y", 1000);
    expect(allow("a", 1500)).toBe(true);
  });
});
