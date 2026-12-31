import type { Locale } from "./i18n/locale";
import { currentLocale } from "./i18n/m";

export const INTL_LOCALE: Record<Locale, string> = { en: "en-GB", sk: "sk-SK" };

const DAY = { day: "numeric", month: "long", year: "numeric" } as const;

/** "31 December 2026". In UTC on both sides, so the server and every browser show the same day. */
export const formatDay = (isoDate: string, locale = currentLocale()): string =>
  new Date(`${isoDate}T00:00:00Z`).toLocaleDateString(INTL_LOCALE[locale], { ...DAY, timeZone: "UTC" });

/** The day a moment falls on, in the time zone of whoever runs this (the server). */
export const formatInstantDay = (at: string, locale = currentLocale()): string =>
  new Date(at).toLocaleDateString(INTL_LOCALE[locale], DAY);
