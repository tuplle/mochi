import { open, sharedList, wishCard } from "./support/actions";
import { expect, test, type User } from "./support/fixtures";

/** Nothing of this may be on a page of the owner, open or folded away. */
const FORBIDDEN = /reserved|organiz|Join this gift|Leave this list|\d\s?%/i;

async function seenBy(owner: User, paths: string[]) {
  const pages: { visible: string; all: string }[] = [];
  for (const path of paths) {
    await open(owner.page, path);
    const main = owner.page.locator("main");
    await expect(main.getByRole("heading").first()).toBeVisible();
    pages.push({ visible: await main.innerText(), all: (await main.textContent()) ?? "" });
  }
  return pages;
}

test("the owner sees the same before and after a gift is reserved and shared", async ({ signedIn }) => {
  const [owner, anna, ben, cyril] = [
    await signedIn("owner"),
    await signedIn("anna"),
    await signedIn("ben"),
    await signedIn("cyril"),
  ];
  const { path } = await sharedList(owner, [anna, ben, cyril], [{ name: "Camera", price: "499,00" }, { name: "Book" }]);
  // taken after everybody joined: each of them adds a name to the list and an entry to the feed
  const paths = [path, "/", "/activity/"];
  const before = await seenBy(owner, paths);

  await open(anna.page, path);
  await wishCard(anna.page, "Camera").getByRole("button", { name: "Reserve" }).click();
  await expect(anna.page.getByText("You are organizing this gift", { exact: true })).toBeVisible();
  await open(ben.page, path);
  await ben.page.getByRole("button", { name: "Join this gift" }).click();
  await expect(ben.page.getByText("You are part of this gift", { exact: true })).toBeVisible();
  await open(anna.page, path);
  await anna.page.getByRole("button", { name: "Require approval" }).click();
  await expect(anna.page.getByText("Joining: needs your approval")).toBeVisible();
  await open(cyril.page, path);
  await cyril.page.getByRole("button", { name: "Ask to join this gift" }).click();
  await expect(cyril.page.getByText("Request sent, waiting for the organizer")).toBeVisible();

  const after = await seenBy(owner, paths);
  expect(after).toEqual(before);
  for (const page of after) expect(page.all).not.toMatch(FORBIDDEN);
});
