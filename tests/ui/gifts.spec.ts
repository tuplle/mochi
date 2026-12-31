import type { Page } from "@playwright/test";
import { confirm, open, sharedList, wishCard } from "./support/actions";
import { expect, test } from "./support/fixtures";

const CAMERA = { name: "Camera", price: "499,00" };
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const text = (page: Page, value: string) => page.getByText(value, { exact: true });

test("reserving makes a gift that others join in equal shares", async ({ signedIn }) => {
  const [owner, anna, ben] = [await signedIn("owner"), await signedIn("anna"), await signedIn("ben")];
  const { path } = await sharedList(owner, [anna, ben], [CAMERA]);

  await button(anna.page, "Reserve").click();
  await expect(text(anna.page, "Reserved. You are organizing this gift.")).toBeVisible();
  await expect(text(anna.page, "100 % · €499.00")).toBeVisible();

  await open(ben.page, path);
  await button(ben.page, "Join this gift").click();
  await expect(text(ben.page, "You joined the gift.")).toBeVisible();
  await expect(text(ben.page, "50 % · €249.50")).toHaveCount(2);
});

test("the organizer approves and declines requests", async ({ signedIn }) => {
  const [owner, anna, cyril, dana] = [
    await signedIn("owner"),
    await signedIn("anna"),
    await signedIn("cyril"),
    await signedIn("dana"),
  ];
  const { path } = await sharedList(owner, [anna, cyril, dana], [CAMERA]);
  await button(anna.page, "Reserve").click();
  await button(anna.page, "Require approval").click();
  await expect(text(anna.page, "Joining: needs your approval")).toBeVisible();

  await open(cyril.page, path);
  await button(cyril.page, "Ask to join this gift").click();
  await expect(text(cyril.page, "Request sent, waiting for the organizer")).toBeVisible();
  await open(anna.page, path);
  await button(anna.page, "Decline").click();
  await expect(text(anna.page, `${cyril.name} wants to join`)).toHaveCount(0);
  await open(cyril.page, path);
  await expect(text(cyril.page, "The organizer declined your request")).toBeVisible();

  await open(dana.page, path);
  await button(dana.page, "Ask to join this gift").click();
  await expect(text(dana.page, "Request sent, waiting for the organizer")).toBeVisible();
  await open(anna.page, path);
  await button(anna.page, "Approve").click();
  await expect(text(anna.page, `${dana.name} wants to join`)).toHaveCount(0);
  await open(dana.page, path);
  await button(dana.page, "Your request was approved: join").click();
  await expect(text(dana.page, "You are part of this gift")).toBeVisible();
});

test("organizing is handed over before leaving", async ({ signedIn }) => {
  const [owner, anna, ben] = [await signedIn("owner"), await signedIn("anna"), await signedIn("ben")];
  const { path } = await sharedList(owner, [anna, ben], [CAMERA]);
  await button(anna.page, "Reserve").click();
  await expect(text(anna.page, "You are organizing this gift")).toBeVisible();
  await open(ben.page, path);
  await button(ben.page, "Join this gift").click();
  await expect(text(ben.page, "You are part of this gift")).toBeVisible();

  await open(anna.page, path);
  await button(anna.page, "Leave").click();
  const refusal = anna.page.getByRole("dialog");
  await expect(refusal).toContainText("Hand over organizing to someone else first, then you can leave.");
  await expect(refusal.getByRole("button", { name: "Leave gift" })).toHaveCount(0);
  await refusal.getByRole("button", { name: "Close" }).click();

  await anna.page.getByRole("combobox", { name: "New organizer" }).selectOption({ label: ben.name });
  await button(anna.page, "Hand over organizing").click();
  await expect(text(anna.page, "You are part of this gift")).toBeVisible();
  await confirm(anna.page, "Leave", "Leave gift");
  await expect(text(anna.page, "You left the gift.")).toBeVisible();

  await open(ben.page, path);
  await expect(text(ben.page, "You are organizing this gift")).toBeVisible();
  await expect(text(ben.page, "100 % · €499.00")).toBeVisible();
  await confirm(ben.page, "Leave", "Leave gift");
  await expect(button(ben.page, "Reserve")).toBeVisible();
});

test("a removed person loses the list", async ({ signedIn }) => {
  const [owner, anna] = [await signedIn("owner"), await signedIn("anna")];
  const { path } = await sharedList(owner, [anna], [CAMERA]);
  await confirm(owner.page, `Remove ${anna.name}`, `Remove ${anna.name}`);
  await expect(text(owner.page, "Removed from the list.")).toBeVisible();

  await open(anna.page, path);
  await expect(anna.page.getByRole("heading", { name: "List not found" })).toBeVisible();
});

test("a received gift is celebrated and becomes history", async ({ signedIn }) => {
  const [owner, anna, ben] = [await signedIn("owner"), await signedIn("anna"), await signedIn("ben")];
  const { path } = await sharedList(owner, [anna, ben], [CAMERA]);
  await button(anna.page, "Reserve").click();
  await expect(text(anna.page, "You are organizing this gift")).toBeVisible();
  await open(ben.page, path);
  await button(ben.page, "Join this gift").click();
  await expect(text(ben.page, "You are part of this gift")).toBeVisible();

  await open(owner.page, path);
  await confirm(owner.page, "I received it", "Yes, I received it");
  const celebration = owner.page.getByRole("dialog", { name: "Surprise unwrapped!" });
  await expect(celebration).toContainText(anna.name);
  await expect(celebration).toContainText(ben.name);
  await celebration.getByRole("button", { name: "Back to my list" }).click();
  await expect(celebration).toBeHidden();

  await owner.page.getByText("Received gifts (1)").click();
  await expect(text(owner.page, `From ${[anna.name, ben.name].sort().join(", ")}`)).toBeVisible();
  // neither the split nor what somebody paid
  const main = await owner.page.locator("main").textContent();
  expect(main).not.toMatch(/\d\s?%|249\.50/);

  await open(anna.page, path);
  await anna.page.getByText("Finished gifts you were part of (1)").click();
  await expect(anna.page.getByText(`${ben.name}: 50 % · €249.50`)).toBeVisible();
});

test("reserving a wish the owner just removed says so", async ({ signedIn }) => {
  const [owner, anna] = [await signedIn("owner"), await signedIn("anna")];
  await sharedList(owner, [anna], [CAMERA]);

  await confirm(owner.page, "Remove Camera", "Remove wish");
  await expect(text(owner.page, "Wish removed.")).toBeVisible();

  await wishCard(anna.page, "Camera").getByRole("button", { name: "Reserve" }).click();
  // a toast of the app, not an error page
  await expect(anna.page.getByRole("alert")).toContainText("This wish is no longer on the list.");
  await expect(anna.page.getByRole("heading", { name: "Birthday" })).toBeVisible();
  await expect(wishCard(anna.page, "Camera")).toHaveCount(0);
});
