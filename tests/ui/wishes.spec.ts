import { readFileSync } from "node:fs";
import { addWish, confirm, createList, open, wishCard } from "./support/actions";
import { expect, test } from "./support/fixtures";
import { ROOT } from "./support/server";

test("an empty list teaches and takes a first wish", async ({ signedIn }) => {
  const { page } = await signedIn("first");
  await createList(page, "Birthday");
  await expect(page.getByRole("heading", { name: "Your list is empty" })).toBeVisible();
  await page.getByRole("button", { name: "Add your first wish" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a wish" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Kettle");
  await dialog.getByRole("button", { name: "Add to list" }).click();
  await expect(wishCard(page, "Kettle")).toBeVisible();
  await expect(page.getByText("1 wish", { exact: true })).toBeVisible();
});

test("the add dialog starts clean every time", async ({ signedIn }) => {
  const { page } = await signedIn("clean");
  await createList(page, "Birthday");
  const dialog = page.getByRole("dialog", { name: "Add a wish" });
  const trigger = page.getByRole("button", { name: "Add a wish", exact: true });

  await trigger.click();
  await expect(dialog.getByRole("radio", { name: "Nice to have" })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "Gift" })).toBeChecked();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await addWish(page, { name: "Camera", priority: "Dream wish", icon: "Camera", price: "499,00" });
  await expect(wishCard(page, "Camera")).toContainText("Dream wish");
  await expect(wishCard(page, "Camera")).toContainText("€499.00");

  await trigger.click();
  await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("");
  await expect(dialog.getByRole("radio", { name: "Nice to have" })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "Gift" })).toBeChecked();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await addWish(page, { name: "Book", priority: "Really want it" });
  await expect(wishCard(page, "Book")).toContainText("Really want it");
});

test("editing shows the saved values, also after a cancel", async ({ signedIn }) => {
  const { page } = await signedIn("edit");
  await createList(page, "Birthday");
  await addWish(page, { name: "Camera", priority: "Dream wish", price: "499,00", icon: "Camera" });

  const trigger = page.getByRole("button", { name: "Edit Camera" });
  const dialog = page.getByRole("dialog", { name: "Edit wish" });
  const name = dialog.getByRole("textbox", { name: "Name" });
  await trigger.click();
  await expect(name).toHaveValue("Camera");
  await expect(dialog.getByRole("textbox", { name: "Price" })).toHaveValue("499.00");
  await expect(dialog.getByRole("radio", { name: "Dream wish" })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "Camera" })).toBeChecked();

  await name.fill("Something else");
  await dialog.getByRole("radio", { name: "Nice to have" }).check();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await trigger.click();
  await expect(name).toHaveValue("Camera");
  await expect(dialog.getByRole("radio", { name: "Dream wish" })).toBeChecked();

  await name.fill("Camera II");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Wish saved.")).toBeVisible();
  await expect(wishCard(page, "Camera II")).toBeVisible();
});

test("removing a wish and deleting a list ask first", async ({ signedIn }) => {
  const { page } = await signedIn("remove");
  await createList(page, "Birthday");
  await addWish(page, { name: "Camera" });

  await confirm(page, "Remove Camera", "Remove wish");
  await expect(page.getByText("Wish removed.")).toBeVisible();
  await expect(wishCard(page, "Camera")).toHaveCount(0);

  await confirm(page, "Delete this list", "Delete list");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Create your first list" })).toBeVisible();
});

test("what is typed right after the first open is kept on a slow network", async ({ signedIn }) => {
  const { page } = await signedIn("slow");
  const path = await createList(page, "Birthday");
  await addWish(page, { name: "Camera" });

  // Qwik's loader hears the clicks; every other script arrives only after the text is typed
  const { qwikLoader } = JSON.parse(readFileSync(`${ROOT}dist/q-manifest.json`, "utf8"));
  let release = () => {};
  const typed = new Promise<void>((resolve) => (release = resolve));
  let held = 0;
  await page.route("**/build/*.js", async (route) => {
    if (!route.request().url().endsWith(qwikLoader)) {
      held++;
      await typed;
    }
    await route.continue();
  });
  await page.goto(path, { waitUntil: "commit" });
  await page.waitForFunction(() => "events" in ((window as { _qwikEv?: object })._qwikEv ?? {}));

  await page.getByRole("button", { name: "Edit Camera" }).click();
  const name = page.getByRole("dialog", { name: "Edit wish" }).getByRole("textbox", { name: "Name" });
  await name.fill("Typed");
  expect(held, "scripts held back").toBeGreaterThan(0);
  const late = page.waitForLoadState("networkidle");
  release();
  await late;
  // whatever was waiting for its script has run by now
  await page.waitForTimeout(1000);
  await expect(name).toHaveValue("Typed");
});

test("a second click while the wish is being sent adds nothing", async ({ signedIn }) => {
  const { page } = await signedIn("double");
  const path = await createList(page, "Birthday");
  await page.getByRole("button", { name: "Add a wish", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add a wish" });
  await expect(dialog.getByRole("radio", { name: "Nice to have" })).toBeChecked();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Kettle");

  // a slow server: the dialog is still open for the second click
  let sent = 0;
  await page.route("**/*qaction=*", async (route) => {
    sent++;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  const submit = dialog.getByRole("button", { name: "Add to list" });
  await submit.click();
  await page.waitForTimeout(200);
  await submit.click({ force: true });
  await expect(dialog).toBeHidden();
  // Qwik sends a second submission only after the first is answered: give it the time to
  await page.waitForTimeout(2000);
  expect(sent, "submissions").toBe(1);
  await open(page, path);
  await expect(wishCard(page, "Kettle")).toHaveCount(1);
});

test("opening a form does not jump into a field, which on a phone would raise the keyboard", async ({ signedIn }) => {
  const { page } = await signedIn("focus");
  await createList(page, "Birthday");
  await page.getByRole("button", { name: "Add a wish", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add a wish" });
  await expect(dialog.getByRole("radio", { name: "Nice to have" })).toBeChecked();
  await expect(dialog.getByRole("textbox", { name: "Name" })).not.toBeFocused();
  // the keyboard goes on into the form from there
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("textbox", { name: "Name" })).toBeFocused();
});
