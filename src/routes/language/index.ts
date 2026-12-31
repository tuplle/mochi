import type { RequestHandler } from "@qwik.dev/router";
import { getDb } from "~/lib/db/server";
import { isLocale } from "~/lib/i18n/locale";
import { setLocaleCookie } from "~/lib/i18n/request";
import { safeRedirectPath } from "~/lib/redirect";
import { saveLanguage } from "~/lib/services/account";
import { currentUserId } from "~/lib/session";

/** Where the language switcher posts. A plain form: the whole page loads again in the new language. */
export const onPost: RequestHandler = async (ev) => {
  const form = (await ev.parseBody()) as Record<string, unknown> | null;
  const locale = form?.locale;
  if (isLocale(locale)) {
    setLocaleCookie(ev, locale);
    const userId = currentUserId(ev);
    if (userId) await saveLanguage(getDb(ev.env), userId, locale, true);
  }
  throw ev.redirect(303, safeRedirectPath(form?.redirectTo));
};

/** Somebody opened the address: there is nothing to see here. */
export const onGet: RequestHandler = (ev) => {
  throw ev.redirect(302, "/");
};
