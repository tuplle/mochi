/**
 * What each member of a gift pool pays, from the price and their share in percent.
 *
 * Everybody is rounded down to cents and the organizer pays the rest, so the amounts
 * add up to the price (the database does the same with the percentages). Without an
 * organizer the first member takes the rest. No price or a missing share: no amounts.
 * Shares that do not add up to 100 % (finished gifts split by hand) leave the rest unpaid.
 *
 * Counts in whole cents and hundredths of a percent, never in fractions.
 */
export function poolAmounts(
  price: string | null,
  members: { share: number | null; isOrganizer: boolean }[],
): (string | null)[] {
  if (price === null || members.length === 0 || members.some((m) => m.share === null)) return members.map(() => null);

  const total = Math.round(Number(price) * 100);
  const holder = Math.max(
    members.findIndex((m) => m.isOrganizer),
    0,
  );
  const points = members.map((m) => Math.round(m.share! * 100));
  const cents = points.map((p) => Math.floor((total * p) / 10_000));
  if (points.reduce((sum, p) => sum + p, 0) === 10_000) cents[holder] += total - cents.reduce((sum, c) => sum + c, 0);
  return cents.map((c) => (c / 100).toFixed(2));
}
