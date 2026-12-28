import { expect, test, vi } from "vitest";
import { createAuth } from "./auth";
import { createDb } from "./db/client";

// pg emits "error" on an idle connection that dies (database restart); unhandled, it kills the process
test("a lost database connection does not crash the process", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const url = "postgres://nobody:nothing@127.0.0.1:1/none";
  const app = createDb(url);
  const auth = createAuth({ databaseUrl: url, baseURL: "http://localhost", secret: "x".repeat(32), sendMail: async () => {} });
  for (const pool of [app.pool, auth.pool]) {
    expect(() => pool.emit("error", new Error("terminating connection"), {} as never)).not.toThrow();
    await pool.end();
  }
  expect(log).toHaveBeenCalledWith("database connection lost (auth):", "terminating connection");
});
