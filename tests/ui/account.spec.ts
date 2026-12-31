import { readFile } from "node:fs/promises";
import { confirm, open } from "./support/actions";
import { expect, test } from "./support/fixtures";

test("renames, exports and deletes the account", async ({ signedIn }) => {
  const { page, email } = await signedIn("nora");
  await open(page, "/account/");

  await page.getByRole("textbox", { name: "Name" }).fill("Nora Novak");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Name saved.")).toBeVisible();
  await expect(page.getByTitle("Your account")).toContainText("Nora Novak");

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download my data" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("mochi-export.json");
  const data = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(data.profile.email).toBe(email);

  await confirm(page, "Delete my account", "Delete account");
  await expect(page.getByRole("heading", { name: "Wishlists without spoilers" })).toBeVisible();
});
