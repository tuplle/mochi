import { addWish, open, sharedList, wishCard } from "./support/actions";
import { expect, test } from "./support/fixtures";

test("a newcomer is told what will show up", async ({ signedIn }) => {
  const { page } = await signedIn("new");
  await open(page, "/activity/");
  await expect(page.getByRole("heading", { name: "Nothing here yet" })).toBeVisible();
});

test("a guest reads about wishes and gifts, without the name of who reserved", async ({ signedIn }) => {
  const [owner, anna, ben] = [await signedIn("owner"), await signedIn("anna"), await signedIn("ben")];
  const { path } = await sharedList(owner, [anna, ben], []);
  await addWish(owner.page, { name: "Camera" });
  await open(anna.page, path);
  await wishCard(anna.page, "Camera").getByRole("button", { name: "Reserve" }).click();
  await expect(anna.page.getByText("You are organizing this gift", { exact: true })).toBeVisible();

  await open(ben.page, "/activity/");
  await expect(ben.page.getByText(`${owner.name} added Camera`, { exact: true })).toBeVisible();
  await expect(ben.page.getByText("Camera was reserved", { exact: true })).toBeVisible();
  await expect(ben.page.locator("main")).not.toContainText(anna.name);
});

test("new activity is offered when the tab comes back", async ({ signedIn }) => {
  const [owner, anna] = [await signedIn("owner"), await signedIn("anna")];
  await sharedList(owner, [anna], []);
  await open(anna.page, "/activity/");
  await addWish(owner.page, { name: "Book" });

  const banner = anna.page.getByText("There is new activity.");
  await expect(banner).toHaveCount(0);
  await anna.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(banner).toBeVisible();
  await anna.page.getByRole("button", { name: "Refresh" }).click();
  await expect(anna.page.getByText(`${owner.name} added Book`, { exact: true })).toBeVisible();
  await expect(banner).toHaveCount(0);
});
