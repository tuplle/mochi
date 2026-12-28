import { expect, test } from "vitest";
import { clientIp } from "./client-ip";

test("uses the socket address unless a proxy header is configured", () => {
  expect(clientIp({ "x-forwarded-for": "6.6.6.6" }, "10.0.0.1", undefined)).toBe("10.0.0.1");
});

test("takes the last value of the proxy header: earlier ones come from the visitor", () => {
  expect(clientIp({ "x-forwarded-for": "1.1.1.1, 6.6.6.6, 203.0.113.7" }, "10.0.0.1", "X-Forwarded-For")).toBe(
    "203.0.113.7",
  );
  expect(clientIp({}, "10.0.0.1", "x-real-ip")).toBe("10.0.0.1");
});

test("reads a header the server delivers as several lines, and ignores an empty one", () => {
  expect(clientIp({ "x-real-ip": ["6.6.6.6", "203.0.113.7"] }, "10.0.0.1", "x-real-ip")).toBe("203.0.113.7");
  expect(clientIp({ "x-real-ip": "203.0.113.7, " }, "10.0.0.1", "x-real-ip")).toBe("10.0.0.1");
});
