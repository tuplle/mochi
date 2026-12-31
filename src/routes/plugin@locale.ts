import type { RequestHandler } from "@qwik.dev/router";
import { getDb } from "~/lib/db/server";
import { applyRequestLocale } from "~/lib/i18n/request";
import { saveLanguage } from "~/lib/services/account";

/**
 * After `plugin@auth.ts`: the account's language is known now. A request without a session
 * needs no environment variable here, which the prerender of /404.html has none of.
 */
export const onRequest: RequestHandler = (ev) =>
  applyRequestLocale(ev, (userId, locale, chosen) => saveLanguage(getDb(ev.env), userId, locale, chosen));
