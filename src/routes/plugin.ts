/**
 * What every request goes through first (`plugin.ts` runs before every `plugin@*.ts`):
 * the language, the security headers, and errors that must be shown as a page of the app (error.tsx).
 */
import { withLocale } from "@qwik.dev/core";
import { isDev } from "@qwik.dev/core/build";
import type { RequestHandler } from "@qwik.dev/router";
import { AbortMessage, RewriteMessage, ServerError } from "@qwik.dev/router/middleware/request-handler";
import { decideLocale, LOCALE_COOKIE } from "~/lib/i18n/locale";
import { safeUrl } from "~/lib/safe-url";
import { securityHeaders } from "~/lib/security-headers";

const CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export const onRequest: RequestHandler = async (ev) => {
  // before anything can fail, so that an error page is in the visitor's language too;
  // plugin@locale.ts looks again once the account is known
  const { locale } = decideLocale({
    account: null,
    cookie: ev.cookie.get(LOCALE_COOKIE)?.value,
    acceptLanguage: ev.request.headers.get("accept-language"),
  });
  ev.locale(locale);
  // appended: the router has already said what its loader data varies by
  ev.headers.append("vary", "Cookie, Accept-Language");

  // the dev server injects inline scripts of its own, so scripts are restricted in the built app only
  const nonce = isDev ? undefined : crypto.randomUUID().replaceAll("-", "");
  // Qwik puts it on every script it renders
  ev.sharedMap.set("@nonce", nonce);
  // behind a proxy the protocol comes from ORIGIN
  const headers = securityHeaders({ https: ev.url.protocol === "https:", nonce });
  for (const [name, value] of Object.entries(headers)) ev.headers.set(name, value);

  // The CSRF check, the same rule as the router's own, which is off (see fastify-qwik.ts): that one
  // runs before any of our code and answers with a page of its own.
  if (CHANGING.has(ev.method) && ev.request.headers.get("origin") !== ev.url.origin)
    throw ev.error(403, "Cross-site request refused");

  try {
    await withLocale(locale, () => ev.next());
  } catch (error) {
    // redirects, `ev.error()` and the router's other signals go on; development keeps its overlay
    const signal = error instanceof ServerError || error instanceof AbortMessage || error instanceof RewriteMessage;
    if (signal || isDev || ev.headersSent) throw error;
    console.error("request failed:", ev.method, safeUrl(ev.url.pathname), error);
    throw ev.error(500, "Server Error");
  }
};
