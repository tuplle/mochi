/**
 * Every test gets browsers of its own: a visitor or a freshly signed-in user,
 * each with its own context and client address. Any uncaught error in a page and
 * any CSP violation fails the test.
 */
import { randomBytes } from "node:crypto";
import { expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { open } from "./actions";
import { startServer, type AppServer } from "./server";

export interface Visitor {
  context: BrowserContext;
  page: Page;
}

export interface User extends Visitor {
  name: string;
  email: string;
}

let clients = 0;

export const test = base.extend<
  // `locale` is the browser's, such as "sk-SK"; without it the browser speaks English
  { visitor: (locale?: string) => Promise<Visitor>; signedIn: (prefix: string, locale?: string) => Promise<User> },
  { app: AppServer }
>({
  app: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures a fixture needs from this pattern
    async ({}, use, workerInfo) => {
      const app = await startServer(workerInfo.parallelIndex);
      await use(app);
      await app.stop();
    },
    { scope: "worker" },
  ],

  visitor: async ({ app, browser }, use, testInfo) => {
    // the cap is 100 sign-in e-mails an hour; one test needs a handful
    if (app.signInMailCount() >= 80) await app.restart();
    const errors: string[] = [];
    const contexts: BrowserContext[] = [];

    await use(async (locale) => {
      const n = ++clients;
      const context = await browser.newContext({
        baseURL: app.baseURL,
        locale: locale ?? testInfo.project.use.locale,
        viewport: testInfo.project.use.viewport,
        extraHTTPHeaders: { "x-test-ip": `10.${testInfo.parallelIndex}.${n >> 8}.${n & 255}` },
      });
      contexts.push(context);
      context.on("weberror", (error) => errors.push(error.error().stack ?? error.error().message));
      context.on("console", (message) => {
        if (message.text().startsWith("CSP violation")) errors.push(message.text());
      });
      await context.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) =>
          console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`),
        );
      });
      return { context, page: await context.newPage() };
    });

    await Promise.all(contexts.map((context) => context.close()));
    expect(errors, "errors in the pages").toEqual([]);
  },

  signedIn: async ({ app, visitor }, use) => {
    await use(async (prefix, locale) => {
      const { context, page } = await visitor(locale);
      // the display name of a new account is the part before the @
      const name = `${prefix}-${randomBytes(3).toString("hex")}`;
      const email = `${name}@example.test`;
      const response = await context.request.post("/api/auth/sign-in/magic-link", {
        data: { email, callbackURL: "/" },
        headers: { origin: app.baseURL },
      });
      expect(response.status(), "sign-in link requested").toBe(200);
      await open(page, await app.waitForSignInLink(email));
      return { context, page, name, email };
    });
  },
});

export { expect };
