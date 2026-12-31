import { createList, open } from "./support/actions";
import { expect, test } from "./support/fixtures";

const LANDING = "Wishlists without spoilers";

test("signs in through the form and signs out", async ({ app, visitor }) => {
  const { page } = await visitor();
  const email = `form-${Date.now()}-${test.info().workerIndex}@example.test`;
  await open(page, "/login/");
  await page.getByRole("textbox", { name: "E-mail" }).fill(email);
  await page.getByRole("button", { name: "E-mail me a sign-in link" }).click();
  // an alert: a screen reader announces it although it appears with its text already in it
  await expect(page.getByRole("alert")).toHaveText("Check your inbox: the sign-in link is valid for 10 minutes.");
  // the confirmation takes the place of the form, with a way back to it
  const field = page.getByRole("textbox", { name: "E-mail" });
  await expect(field).toHaveCount(0);
  await page.getByRole("link", { name: "Send another link" }).click();
  await expect(field).toBeVisible();
  await expect(page.getByText("We e-mail you a link, no password needed.")).toBeVisible();

  await open(page, await app.waitForSignInLink(email));
  await expect(page.getByRole("heading", { name: "Create your first list" })).toBeVisible();

  await open(page, "/account/");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: LANDING })).toBeVisible();

  await open(page, "/account/");
  await expect(page).toHaveURL(/\/login\/\?redirectTo=%2Faccount%2F/);
});

test("back after sign-out shows nothing private", async ({ signedIn }) => {
  const { page } = await signedIn("back");
  const path = await createList(page, "Secret list");
  // loaded as a whole page, as from a link or a reload: that is what a browser may keep
  await open(page, path);
  await page.getByTitle("Your account").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: LANDING })).toBeVisible();

  await page.goBack(); // the account page
  await page.goBack(); // the list
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveURL(new RegExp(`/login/|${path}`));
  await expect(page.getByRole("heading", { name: "Secret list" })).toHaveCount(0);
});

test("a command after the session ended elsewhere leads to sign-in", async ({ signedIn }) => {
  const { context, page } = await signedIn("elsewhere");
  await createList(page, "Old tab");

  const other = await context.newPage();
  await open(other, "/account/");
  await other.getByRole("button", { name: "Sign out" }).click();
  await expect(other.getByRole("heading", { name: LANDING })).toBeVisible();

  await page.getByRole("button", { name: "Create a share link" }).click();
  await expect(page).toHaveURL(/\/login\//);
  // the navbar is the signed-out one again
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(page.getByTitle("Your account")).toHaveCount(0);
});
