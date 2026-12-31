/** What only a browser shows about the two languages: texts drawn by scripts, and the room they take. */
import type { Page } from "@playwright/test";
import { LIST_URL, open } from "./support/actions";
import { expect, test } from "./support/fixtures";

const SK = "sk-SK";
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
/** How many pixels the page can be scrolled sideways. */
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("the browser's language is used until another one is chosen", async ({ visitor }) => {
  const { page } = await visitor(SK);
  await open(page, "/");
  await expect(heading(page, "Zoznamy prianí bez prezradených prekvapení")).toBeVisible();
  await expect(page.getByText("Voľba sa uloží do cookie.")).toBeVisible();

  await page.getByRole("button", { name: "English" }).click();
  await expect(heading(page, "Wishlists without spoilers")).toBeVisible();
  await page.reload();
  await expect(heading(page, "Wishlists without spoilers")).toBeVisible();
  // a navigation without a page load draws the next page in the browser
  await page.getByRole("link", { name: "Get started" }).click();
  await expect(heading(page, "Sign in")).toBeVisible();
});

test("what the browser draws itself is in Slovak too", async ({ signedIn, browserName }) => {
  const { page, context } = await signedIn("jazyk", SK);
  // Firefox has no such permission and needs none to write
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  await page.getByRole("textbox", { name: "Názov" }).fill("Narodeniny");
  await page.getByRole("button", { name: "Vytvoriť zoznam" }).click();
  await page.waitForURL(LIST_URL);

  await page.getByRole("button", { name: "Pridať prianie", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Pridať prianie" });
  await expect(dialog.getByRole("radio", { name: "Potešilo by" })).toBeChecked();
  await dialog.getByRole("textbox", { name: "Názov" }).fill("Bicykel");
  await dialog.getByRole("textbox", { name: "Cena" }).fill("499,00");
  await dialog.getByRole("radio", { name: "Vysnívané prianie" }).check();
  await dialog.getByRole("button", { name: "Pridať do zoznamu" }).click();
  await expect(dialog).toBeHidden();
  // the wish appears without a page load: its texts are drawn by the script
  const wish = page.getByRole("listitem").filter({ has: page.getByText("Bicykel", { exact: true }) });
  await expect(wish.getByText("Vysnívané prianie")).toBeVisible();
  await expect(wish.getByText("499,00\u00a0€")).toBeVisible();
  await expect(wish.getByRole("button", { name: "Upraviť: Bicykel" })).toBeVisible();

  await page.getByRole("button", { name: "Vytvoriť odkaz na zdieľanie" }).click();
  const copy = page.getByRole("button", { name: "Kopírovať odkaz" });
  await expect(copy).toHaveText("Kopírovať");
  await copy.click();
  await expect(copy).toHaveText("Skopírované");
  await expect(page.getByText("Odkaz je skopírovaný")).toBeAttached();

  await page.getByRole("navigation", { name: "Hlavné menu" }).getByRole("link", { name: "Novinky" }).click();
  await expect(heading(page, "Novinky")).toBeVisible();
  await expect(page).toHaveTitle("Novinky · Mochi");
});

test("a message a script makes up is in the chosen language", async ({ visitor }) => {
  const { page, context } = await visitor(SK);
  await context.addInitScript(() => {
    Reflect.deleteProperty(window, "PublicKeyCredential");
  });
  await open(page, "/login/");
  await page.getByRole("button", { name: "Prihlásiť sa prístupovým kľúčom" }).click();
  await expect(page.getByRole("alert")).toHaveText("Tento prehliadač nepodporuje prístupové kľúče.");
});

test("a refused invitation is explained even after the language was switched in another tab", async ({
  app,
  signedIn,
}) => {
  const owner = await signedIn("autor", SK);
  const stranger = await signedIn("cudzi", SK);
  await owner.page.getByRole("textbox", { name: "Názov" }).fill("Oslava");
  await owner.page.getByRole("button", { name: "Vytvoriť zoznam" }).click();
  await owner.page.waitForURL(LIST_URL);
  const invited = `pozvany-${Date.now()}-${test.info().workerIndex}@example.test`;
  await owner.page.getByRole("textbox", { name: "E-mail, na ktorý pošleme pozvánku" }).fill(invited);
  await owner.page.getByRole("button", { name: "Pozvať", exact: true }).click();
  const invitationLink = /http\S*\/join\/[A-Za-z0-9_-]+\/?/;
  const link = (await app.mail(invited, invitationLink)).match(invitationLink)![0];

  await open(stranger.page, link);
  const otherTab = await stranger.context.newPage();
  await open(otherTab, "/");
  await otherTab.getByRole("button", { name: "English" }).click();
  await expect(otherTab.getByRole("button", { name: "English" })).toHaveAttribute("aria-current", "true");

  // the first tab is still in Slovak, the answer to its click is written in English
  await stranger.page.getByRole("button", { name: "Pridať sa do zoznamu" }).click();
  await expect(stranger.page.getByRole("alert")).toContainText("Z tohto účtu sa pozvánka prijať nedá.");
});

test("the longer Slovak texts never make a page scroll sideways", async ({ signedIn, visitor }) => {
  const [owner, guest] = [await signedIn("autor", SK), await signedIn("host", SK)];
  await owner.page.getByRole("textbox", { name: "Názov" }).fill("Narodeniny");
  await owner.page.getByRole("button", { name: "Vytvoriť zoznam" }).click();
  await owner.page.waitForURL(LIST_URL);
  const path = new URL(owner.page.url()).pathname;
  await owner.page.getByRole("button", { name: "Pridať prianie", exact: true }).click();
  const dialog = owner.page.getByRole("dialog", { name: "Pridať prianie" });
  await expect(dialog.getByRole("radio", { name: "Potešilo by" })).toBeChecked();
  // the page under an open dialog measures nothing: look at what is in it
  const outside = await dialog.evaluate((el) =>
    [...el.querySelectorAll("input, textarea, button, label")]
      .filter((control) => {
        const box = control.getBoundingClientRect();
        return box.width > 0 && (box.left < 0 || box.right > window.innerWidth);
      })
      .map((control) => control.outerHTML.slice(0, 80)),
  );
  expect(outside, "what sticks out of the dialog of a new wish").toEqual([]);
  await dialog.getByRole("textbox", { name: "Názov" }).fill("Bicykel");
  await dialog.getByRole("button", { name: "Pridať do zoznamu" }).click();
  await expect(dialog).toBeHidden();
  await owner.page.getByRole("button", { name: "Vytvoriť odkaz na zdieľanie" }).click();
  const link = await owner.page.getByRole("textbox", { name: "Odkaz na zdieľanie" }).inputValue();

  const anonymous = await visitor(SK);
  await open(anonymous.page, link);
  await open(guest.page, link);
  expect(await overflow(anonymous.page), "invitation").toBe(0);
  await guest.page.getByRole("button", { name: "Pridať sa do zoznamu" }).click();
  await guest.page.waitForURL(LIST_URL);
  await guest.page.getByRole("button", { name: "Rezervovať" }).click();
  await expect(guest.page.getByText("Tento darček organizuješ ty", { exact: true })).toBeVisible();

  const pages: [string, Page, string][] = [
    ["home of the owner", owner.page, "/"],
    ["list of the owner", owner.page, path],
    ["account", owner.page, "/account/"],
    ["pool panel of a guest", guest.page, path],
    ["activity of a guest", guest.page, "/activity/"],
    ["landing", anonymous.page, "/"],
    ["privacy", anonymous.page, "/privacy/"],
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
