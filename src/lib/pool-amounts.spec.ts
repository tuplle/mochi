import { describe, expect, it } from "vitest";
import { poolAmounts } from "./pool-amounts";

const organizer = (share: number | null) => ({ share, isOrganizer: true });
const member = (share: number | null) => ({ share, isOrganizer: false });

describe("poolAmounts", () => {
  it("rounds members down to cents and leaves the rest of the price to the organizer", () => {
    expect(poolAmounts("499.00", [organizer(33.34), member(33.33), member(33.33)])).toEqual([
      "166.38",
      "166.31",
      "166.31",
    ]);
    expect(poolAmounts("10000.00", [organizer(14.32), ...Array.from({ length: 6 }, () => member(14.28))])).toEqual([
      "1432.00",
      ...Array(6).fill("1428.00"),
    ]);
  });

  it("keeps the order of the members, wherever the organizer is", () => {
    expect(poolAmounts("10.00", [member(33.33), organizer(33.34), member(33.33)])).toEqual(["3.33", "3.34", "3.33"]);
  });

  it("gives the whole price to a single member", () => {
    expect(poolAmounts("39.90", [organizer(100)])).toEqual(["39.90"]);
  });

  it("lets the first member take the rest when nobody is the organizer", () => {
    expect(poolAmounts("1.00", [member(33.34), member(33.33), member(33.33)])).toEqual(["0.34", "0.33", "0.33"]);
  });

  it("hands nobody the rest of a gift that was only partly split", () => {
    // finished gifts from the time shares could be set by hand
    expect(poolAmounts("100.00", [organizer(30), member(33.33)])).toEqual(["30.00", "33.33"]);
  });

  it("has no amounts without a price or with a share missing", () => {
    expect(poolAmounts(null, [organizer(50), member(50)])).toEqual([null, null]);
    expect(poolAmounts("20.00", [organizer(50), member(null)])).toEqual([null, null]);
    expect(poolAmounts("20.00", [])).toEqual([]);
  });

  it("works with the highest price the database holds", () => {
    expect(poolAmounts("99999999.99", [organizer(50), member(50)])).toEqual(["50000000.00", "49999999.99"]);
  });
});
