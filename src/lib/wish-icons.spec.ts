import { expect, test } from "vitest";
import { cleanIcon } from "./wish-icons";

test("stores the key of an icon, and nothing for the gift or for anything that is not one", () => {
  expect(cleanIcon("book")).toBe("book");
  // `["book"]` reads as "book" when used as a key
  for (const value of ["gift", "nope", "constructor", "", undefined, ["book"]])
    expect(cleanIcon(value), String(value)).toBeNull();
});
