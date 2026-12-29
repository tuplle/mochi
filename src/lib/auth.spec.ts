import { expect, test, vi } from "vitest";
import { authConfigFromEnv, callAuth, displayNameFromEmail, withClientIp, type Auth } from "./auth";

const complete = {
  DATABASE_URL_AUTH: "postgres://auth@db/mochi",
  BETTER_AUTH_URL: "https://app.mochi.example",
  BETTER_AUTH_SECRET: "s".repeat(32),
};
const config = (values: Record<string, string>) => authConfigFromEnv({ get: (key) => values[key] }, vi.fn());

test("takes the database, address and secret from the environment", () => {
  expect(config(complete)).toMatchObject({
    databaseUrl: complete.DATABASE_URL_AUTH,
    baseURL: complete.BETTER_AUTH_URL,
    secret: complete.BETTER_AUTH_SECRET,
    google: undefined,
    github: undefined,
  });
});

test("takes how long a session lasts from SESSION_DAYS", () => {
  expect(config(complete).sessionDays).toBe(1);
  expect(config({ ...complete, SESSION_DAYS: "14" }).sessionDays).toBe(14);
  expect(() => config({ ...complete, SESSION_DAYS: "never" })).toThrow("SESSION_DAYS");
});

test("names the required variable that is missing", () => {
  for (const key of Object.keys(complete))
    expect(() => config({ ...complete, [key]: "" }), key).toThrow(`${key} is not set`);
});

test("enables a sign-in provider only when both of its values are set", () => {
  for (const [name, provider] of [
    ["GOOGLE", "google"],
    ["GITHUB", "github"],
  ] as const) {
    expect(config({ ...complete, [`${name}_CLIENT_ID`]: "id" })[provider]).toBeUndefined();
    expect(config({ ...complete, [`${name}_CLIENT_SECRET`]: "secret" })[provider]).toBeUndefined();
    expect(config({ ...complete, [`${name}_CLIENT_ID`]: "id", [`${name}_CLIENT_SECRET`]: "secret" })[provider]).toEqual(
      {
        clientId: "id",
        clientSecret: "secret",
      },
    );
  }
});

test("an address with nothing before the @ still gives a name", () => {
  expect(displayNameFromEmail("@example.test")).toBe("Guest");
});

test("the rate limiter is keyed on the address the server sees, never on what the visitor sent", async () => {
  const request = new Request("https://mochi.example/api/auth/x", { headers: { "x-forwarded-for": "6.6.6.6" } });
  expect(withClientIp(request, "203.0.113.7").headers.get("x-forwarded-for")).toBe("203.0.113.7");
  expect(withClientIp(request, undefined).headers.get("x-forwarded-for")).toBe("unknown");

  const handler = vi.fn<(request: Request) => Promise<Response>>(() => Promise.resolve(new Response()));
  const auth = { handler } as unknown as Auth;
  for (const ip of ["203.0.113.7", ""]) await callAuth(auth, "https://mochi.example", "/api/auth/x", {}, ip);
  expect(handler.mock.calls.map(([r]) => r.headers.get("x-forwarded-for"))).toEqual(["203.0.113.7", "unknown"]);
});
