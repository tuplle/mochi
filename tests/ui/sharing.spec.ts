import { addWish, confirm, createList, join, open, shareLink, sharedList, wishCard } from "./support/actions";
import { expect, test } from "./support/fixtures";

test("the share link can be copied and shown as a QR code", async ({ signedIn, browserName }) => {
  const { page, context } = await signedIn("copy");
  // Firefox has no such permission and needs none to write
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await createList(page, "Birthday");
  const link = await shareLink(page);

  const copy = page.getByRole("button", { name: "Copy link" });
  await copy.click();
  await expect(copy).toHaveText("Copied");
  await expect(page.getByText("Link copied")).toBeAttached();
  if (browserName === "chromium") {
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  }

  await page.getByRole("button", { name: "Show the link as a QR code" }).click();
  const dialog = page.getByRole("dialog", { name: "QR code of the share link" });
  const code = dialog.getByRole("img", { name: "QR code" });
  await expect(code).toBeVisible();
  // a picture that does not load is "visible" too, through its alternative text
  await expect.poll(() => code.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});

test("a signed-out visitor joins after signing in", async ({ app, signedIn, visitor }) => {
  const owner = await signedIn("owner");
  const guest = await signedIn("guest");
  const { path, link } = await sharedList(owner, [guest], [{ name: "Camera" }, { name: "Book" }]);
  await wishCard(guest.page, "Camera").getByRole("button", { name: "Reserve" }).click();
  await expect(guest.page.getByText("You are organizing this gift", { exact: true })).toBeVisible();

  const { page } = await visitor();
  await open(page, link);
  await expect(page.getByRole("heading", { name: "Birthday" })).toBeVisible();
  await expect(page.getByText("On the list: 2 wishes")).toBeVisible();
  await expect(page.getByText("Camera")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reserve" })).toHaveCount(0);
  await expect(page.getByText("Reserved")).toHaveCount(0);

  await page.getByRole("button", { name: "Sign in to join" }).click();
  await expect(page).toHaveURL(/\/login\//);
  const email = `joiner-${Date.now()}-${test.info().workerIndex}@example.test`;
  await page.getByRole("textbox", { name: "E-mail" }).fill(email);
  await page.getByRole("button", { name: "E-mail me a sign-in link" }).click();
  await expect(page.getByText("Check your inbox: the sign-in link is valid for 10 minutes.")).toBeVisible();
  await open(page, await app.waitForSignInLink(email));

  await expect(page).toHaveURL(path);
  // signed in and joined, the visitor sees what a guest sees
  await expect(wishCard(page, "Book").getByRole("button", { name: "Reserve" })).toBeVisible();
  await expect(wishCard(page, "Camera").getByText("Reserved", { exact: true })).toBeVisible();
});

test("a pasted link opens the invitation", async ({ signedIn, visitor }) => {
  const owner = await signedIn("owner");
  const { link } = await sharedList(owner, [], []);
  const { page } = await visitor();
  const field = page.getByRole("textbox", { name: "Got a link to someone's list?" });
  const submit = page.getByRole("button", { name: "Open" });

  await open(page, "/");
  await field.fill("https://example.com/x");
  await submit.click();
  await expect(page.getByText("That is not a link to a Mochi list.")).toBeVisible();

  await field.fill(link);
  await submit.click();
  await expect(page).toHaveURL(new RegExp(`${new URL(link).pathname}/`));
  await expect(page.getByRole("heading", { name: "Birthday" })).toBeVisible();
});

test("an e-mail invitation is accepted by its address", async ({ app, signedIn }) => {
  const owner = await signedIn("owner");
  const guest = await signedIn("invited");
  const path = await createList(owner.page, "Party");
  await addWish(owner.page, { name: "Camera" });

  await owner.page.getByRole("textbox", { name: "E-mail address to invite" }).fill(guest.email);
  await owner.page.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(owner.page.getByText("Invitation sent.")).toBeVisible();
  await expect(owner.page.getByText("Not accepted yet")).toBeVisible();

  const invitationLink = /http\S*\/join\/[A-Za-z0-9_-]+\/?/;
  const mail = await app.mail(guest.email, invitationLink);
  await join(guest.page, mail.match(invitationLink)![0]);
  await expect(guest.page).toHaveURL(path);

  await open(owner.page, path);
  await expect(owner.page.getByRole("listitem").filter({ hasText: guest.name })).toBeVisible();
  await expect(owner.page.getByText("Not accepted yet")).toHaveCount(0);
});

test("a revoked link stops working", async ({ signedIn, visitor }) => {
  const owner = await signedIn("owner");
  const { link } = await sharedList(owner, [], []);
  await confirm(owner.page, "Revoke", "Revoke link");
  await expect(owner.page.getByText("The link no longer works.")).toBeVisible();

  const { page } = await visitor();
  await open(page, link);
  await expect(page.getByRole("heading", { name: "This link is not valid any more" })).toBeVisible();
});
