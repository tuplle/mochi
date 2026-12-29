import { describe, expect, it } from "vitest";
import { missingEnv, sessionDays } from "./required-env";

const complete = {
  DATABASE_URL: "postgres://app",
  DATABASE_URL_AUTH: "postgres://auth",
  BETTER_AUTH_URL: "https://mochi.example.com",
  BETTER_AUTH_SECRET: "secret",
  MAILTRAP_API_TOKEN: "token",
  MAILTRAP_FROM_EMAIL: "hello@example.com",
};

describe("missingEnv", () => {
  it("names every required variable that is unset or empty", () => {
    expect(missingEnv(complete)).toEqual([]);
    expect(missingEnv({ ...complete, DATABASE_URL: undefined, BETTER_AUTH_SECRET: "" })).toEqual([
      "DATABASE_URL",
      "BETTER_AUTH_SECRET",
    ]);
  });

  it("needs the mail settings everywhere but on a development server, which prints the sign-in links", () => {
    const noMail = { ...complete, MAILTRAP_API_TOKEN: "", MAILTRAP_FROM_EMAIL: "" };
    expect(missingEnv(noMail)).toEqual(["MAILTRAP_API_TOKEN", "MAILTRAP_FROM_EMAIL"]);
    expect(missingEnv({ ...noMail, NODE_ENV: "development" })).toEqual([]);
  });
});

describe("sessionDays", () => {
  it("is one day unless the variable says otherwise", () => {
    expect([undefined, "", "1", "30", "400"].map(sessionDays)).toEqual([1, 1, 1, 30, 400]);
  });

  it("refuses anything but a whole number of days a browser keeps a cookie for, naming the variable", () => {
    for (const value of ["0", "401", "-1", "1.5", "30d", " 7", "abc"])
      expect(() => sessionDays(value), value).toThrow("SESSION_DAYS");
  });
});
