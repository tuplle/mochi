import { open } from "./support/actions";
import { expect, test } from "./support/fixtures";

const REMOVE = /^Remove .+, added \d{1,2} [A-Z][a-z]+ \d{4}$/;

test("adds a passkey, signs in with it and removes it", async ({ signedIn, browserName }) => {
  test.skip(browserName !== "chromium", "the virtual authenticator needs the Chrome DevTools protocol");
  const { page, context } = await signedIn("key");
  // stands in for the fingerprint reader of a device
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  await open(page, "/account/");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByRole("button", { name: REMOVE })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Wishlists without spoilers" })).toBeVisible();
  await open(page, "/login/");
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page.getByRole("heading", { name: "Create your first list" })).toBeVisible();

  await open(page, "/account/");
  await page.getByRole("button", { name: REMOVE }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText("Passkey removed.")).toBeVisible();
  await expect(page.getByRole("button", { name: REMOVE })).toHaveCount(0);
});
