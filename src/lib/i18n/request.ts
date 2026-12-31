import { withLocale } from "@qwik.dev/core";
import type { RequestEvent } from "@qwik.dev/router";
import { currentSession } from "../session";
import { decideLocale, isLocale, LOCALE_COOKIE, type Locale } from "./locale";

type SaveLanguage = (userId: string, locale: Locale, chosen: boolean) => Promise<void>;

export function setLocaleCookie(ev: Pick<RequestEvent, "cookie" | "url">, locale: Locale) {
  ev.cookie.set(LOCALE_COOKIE, locale, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: ev.url.protocol === "https:",
    maxAge: [52, "weeks"],
  });
}

/** Runs the rest of the request in the language of the account, the cookie or the browser. */
export async function applyRequestLocale(ev: RequestEvent, save: SaveLanguage): Promise<void> {
  const user = currentSession(ev)?.user;
  const decision = decideLocale({
    account: user ? { locale: isLocale(user.locale) ? user.locale : null, chosen: user.localeChosen === true } : null,
    cookie: ev.cookie.get(LOCALE_COOKIE)?.value,
    acceptLanguage: ev.request.headers.get("accept-language"),
  });
  if (decision.cookie) setLocaleCookie(ev, decision.cookie);
  if (user && decision.save) {
    try {
      await save(user.id, decision.save.locale, decision.save.chosen);
    } catch (error) {
      // the page matters more than remembering its language; the next request tries again
      console.error("saving the language failed:", (error as Error).message);
    }
  }
  ev.locale(decision.locale);
  await withLocale(decision.locale, () => ev.next());
}
