import type { Page } from "@playwright/test";
import { addWish, createList, join, open, shareLink, sharedList, wishCard } from "./support/actions";
import { expect, test } from "./support/fixtures";

// without a space there is nowhere to break a line: the worst a name can do
const LIST = "L".repeat(120);
const WISH = "W".repeat(160);

/** How many pixels the page can be scrolled sideways. */
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function rename(page: Page, name: string) {
  await open(page, "/account/");
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Name saved.")).toBeVisible();
}

test("long names never make a page scroll sideways", async ({ signedIn, visitor }) => {
  const [owner, guest] = [await signedIn("owner"), await signedIn("guest")];
  await rename(owner.page, "N".repeat(60));
  await rename(guest.page, "M".repeat(60));
  const path = await createList(owner.page, LIST);
  await addWish(owner.page, { name: WISH, price: "99999999,99", url: `https://example.com/${"u".repeat(200)}` });
  const link = await shareLink(owner.page);
  await join(guest.page, link);
  await wishCard(guest.page, WISH).getByRole("button", { name: "Reserve" }).click();
  await expect(guest.page.getByText("You are organizing this gift", { exact: true })).toBeVisible();
  const anonymous = await visitor();

  const pages: [string, Page, string][] = [
    ["home of the owner", owner.page, "/"],
    ["list of the owner", owner.page, path],
    ["activity of the owner", owner.page, "/activity/"],
    ["account", owner.page, "/account/"],
    ["list of a guest", guest.page, path],
    ["shared with me", guest.page, "/shared/"],
    ["activity", guest.page, "/activity/"],
    ["invitation", anonymous.page, link],
    ["sign-in", anonymous.page, "/login/"],
  ];
  const wide: string[] = [];
  for (const [name, page, address] of pages) {
    await open(page, address);
    await expect(page.locator("main").getByRole("heading").first()).toBeVisible();
    const pixels = await overflow(page);
    if (pixels > 0) wide.push(`${name}: ${pixels} px`);
  }
  expect(wide).toEqual([]);
});

test("the places are a bottom bar on a phone and a menu on a desktop", async ({ signedIn }) => {
  const { page } = await signedIn("places");
  const places = page.getByRole("navigation", { name: "Main" });
  await expect(places).toHaveCount(1);
  const box = (await places.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  if (width < 768) expect(box.y + box.height).toBeGreaterThanOrEqual(height - 1);
  else expect(box.y).toBeLessThan(100);
});

test("icons are still there after moving around without a page load", async ({ signedIn, viewport }) => {
  const [owner, guest] = [await signedIn("owner"), await signedIn("guest")];
  await sharedList(owner, [guest], [{ name: "Camera" }]);
  const { page } = guest;
  const places = page.getByRole("navigation", { name: "Main" });
  await open(page, "/");

  await places.getByRole("link", { name: "Activity" }).click();
  const event = page.getByRole("listitem").filter({ hasText: "added Camera" });
  await expect(event.locator("svg")).toHaveCount(1);
  // the menu of a desktop has no icons
  if (viewport!.width < 768) await expect(places.locator("svg")).toHaveCount(3);
});
