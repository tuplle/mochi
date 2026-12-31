/**
 * A fixed window per key, in memory: it covers one instance of the app, as
 * Better Auth's limiter does. Returns whether the call is still allowed.
 */
export function rateLimiter(max: number, windowMs: number) {
  const windows = new Map<string, { until: number; count: number }>();
  let sweepAt = 0;
  const allow = (key: string, now = Date.now()): boolean => {
    // finished windows go once per window, so the map holds only recent visitors
    if (now >= sweepAt) {
      for (const [k, w] of windows) if (w.until <= now) windows.delete(k);
      sweepAt = now + windowMs;
    }
    let window = windows.get(key);
    if (!window || window.until <= now) {
      window = { until: now + windowMs, count: 0 };
      windows.set(key, window);
    }
    return ++window.count <= max;
  };
  return Object.assign(allow, { size: () => windows.size });
}
