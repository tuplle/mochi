/** What a person does in several tests, through the UI only. */
import { expect, type Page } from "@playwright/test";

export const LIST_URL = /\/lists\/[0-9a-f-]{36}\/$/;

/** Loads a page and waits until the scripts it preloads are there. */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** Creates a list and returns its path. */
export async function createList(page: Page, title: string): Promise<string> {
  await open(page, "/");
  // the first list has its form on the page, the next ones a dialog
  const newList = page.getByRole("button", { name: "New list" });
  await expect(newList.or(page.getByRole("heading", { name: "Create your first list" }))).toBeVisible();
  if (await newList.isVisible()) await newList.click();
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await page.getByRole("button", { name: "Create list" }).click();
  await page.waitForURL(LIST_URL);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return new URL(page.url()).pathname;
}

/** A button that asks first: press it, then the button of its dialog. */
export async function confirm(page: Page, trigger: string, confirmLabel: string) {
  await page.getByRole("button", { name: trigger, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: confirmLabel, exact: true }).click();
}

export interface Wish {
  name: string;
  price?: string;
  url?: string;
  note?: string;
  priority?: "Nice to have" | "Really want it" | "Dream wish";
  /** the label of an icon, such as "Camera" */
  icon?: string;
}

/** The card of one wish, on the owner's and the guest's page. */
export const wishCard = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });

/** Adds a wish through the dialog of the owner's list page. */
export async function addWish(page: Page, wish: Wish) {
  await page.getByRole("button", { name: "Add a wish", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add a wish" });
  // the dialog is ready once it has chosen the default priority
  await expect(dialog.getByRole("radio", { name: "Nice to have" })).toBeChecked();
  await dialog.getByRole("textbox", { name: "Name" }).fill(wish.name);
  if (wish.url) await dialog.getByRole("textbox", { name: "Link" }).fill(wish.url);
  if (wish.price) await dialog.getByRole("textbox", { name: "Price" }).fill(wish.price);
  if (wish.note) await dialog.getByRole("textbox", { name: "Note" }).fill(wish.note);
  if (wish.priority) await dialog.getByRole("radio", { name: wish.priority }).check();
  if (wish.icon) {
    await dialog.getByText("Change icon").click();
    // the radio itself is hidden from view: its label is what a person clicks
    await dialog.getByTitle(wish.icon, { exact: true }).click();
  }
  await dialog.getByRole("button", { name: "Add to list" }).click();
  await expect(dialog).toBeHidden();
  await expect(wishCard(page, wish.name)).toBeVisible();
}

/** Creates the first share link of the list on screen and returns it. */
export async function shareLink(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Create a share link" }).click();
  const field = page.getByRole("textbox", { name: "Share link" });
  await expect(field).toHaveValue(/\/join\//);
  return field.inputValue();
}

/** Accepts a share link as a signed-in user. */
export async function join(page: Page, link: string) {
  await open(page, link);
  await page.getByRole("button", { name: "Join this list" }).click();
  await page.waitForURL(LIST_URL);
}

/** A list of the owner with these wishes, which the guests have joined. Everybody ends on the list page. */
export async function sharedList(owner: { page: Page }, guests: { page: Page }[], wishes: Wish[]) {
  const path = await createList(owner.page, "Birthday");
  for (const wish of wishes) await addWish(owner.page, wish);
  const link = await shareLink(owner.page);
  for (const guest of guests) await join(guest.page, link);
  await open(owner.page, path);
  return { path, link };
}
