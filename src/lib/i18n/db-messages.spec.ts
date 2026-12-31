import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { withLocale } from "@qwik.dev/core";
import { describe, expect, it } from "vitest";
import { DB_MESSAGES, translate } from "../services/wishlist";
import { m } from "./m";

const migrations = join(process.cwd(), "drizzle/migrations");
const sql = readdirSync(migrations, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => readFileSync(join(migrations, entry.name, "migration.sql"), "utf8"))
  .join("\n");

/** What `translate` hands to a person: no ERRCODE means P0001. */
const shown = [...sql.matchAll(/RAISE EXCEPTION '([^']+)'(?:\s+USING ERRCODE = '([^']+)')?/g)]
  .filter(([, , code]) => code === undefined || code === "P0001" || code === "P0002")
  .map(([, message]) => message);

describe("messages raised by the database", () => {
  it("has a text for every one a person can get", () => {
    expect(shown.length).toBeGreaterThan(10);
    expect(shown.filter((message) => !DB_MESSAGES.has(message))).toEqual([]);
  });

  it("says in English what the database says, apart from the two words meant for the code", () => {
    const reworded: Record<string, string> = {
      "invalid share token": "This link is not valid any more.",
      "owner of the list": "This is your own list.",
    };
    for (const message of shown) {
      expect(() => translate({ cause: { code: "P0001", message } })).toThrow(
        expect.objectContaining({ message: reworded[message] ?? message }),
      );
    }
  });

  it("is written in the language of the request", async () => {
    const refusal = { cause: { code: "P0001", message: "transfer the organizer role first" } };
    expect(() => translate(refusal)).toThrow("transfer the organizer role first");
    await withLocale("sk", async () => expect(() => translate(refusal)).toThrow(/Najprv odovzdaj/));
  });

  it("never shows a message nobody wrote a text for", () => {
    for (const message of ["column secret_thing does not exist", "constructor", "__proto__"]) {
      expect(() => translate({ cause: { code: "P0001", message } })).toThrow(m.error_generic());
    }
  });
});
