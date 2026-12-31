/**
 * Which language a request gets: the account's choice, then the `locale` cookie,
 * then the browser, then English. Pure, so it is the same everywhere it is asked.
 */
export type Locale = "en" | "sk";
export const LOCALES: readonly Locale[] = ["en", "sk"];
export const LOCALE_COOKIE = "locale";

export function isLocale(value: unknown): value is Locale {
  return (LOCALES as readonly unknown[]).includes(value);
}

export const toLocale = (value: unknown): Locale => (isLocale(value) ? value : "en");

/** The supported language the browser asks for most, or `null` when it asks for neither. */
export function fromAcceptLanguage(header: string | null | undefined): Locale | null {
  let best: Locale | null = null;
  let bestQuality = 0;
  // no real browser sends more; a longer header is not worth reading
  for (const part of (header ?? "").slice(0, 1000).split(",")) {
    const [tag, ...params] = part.split(";").map((s) => s.trim().toLowerCase());
    const q = params.find((p) => p.startsWith("q="));
    const quality = q ? Number(q.slice(2)) : 1;
    const language = tag.split("-")[0];
    // `>`: of two equally wanted languages the one named first wins
    if (isLocale(language) && quality > bestQuality) {
      best = language;
      bestQuality = quality;
    }
  }
  return best;
}

export interface LocaleInput {
  /** `locale` is the language last used, `chosen` whether the person picked it. */
  account: { locale: Locale | null; chosen: boolean } | null;
  cookie: string | null | undefined;
  acceptLanguage: string | null | undefined;
}

export interface LocaleDecision {
  locale: Locale;
  /** Set the cookie to this; `null`: leave it. */
  cookie: Locale | null;
  /** Write this to the account; `null`: nothing changed. */
  save: { locale: Locale; chosen: boolean } | null;
}

export function decideLocale({ account, cookie, acceptLanguage }: LocaleInput): LocaleDecision {
  const picked = isLocale(cookie) ? cookie : null;
  if (account?.chosen && account.locale) {
    return { locale: account.locale, cookie: picked === account.locale ? null : account.locale, save: null };
  }
  if (account && picked) return { locale: picked, cookie: null, save: { locale: picked, chosen: true } };
  const locale = picked ?? fromAcceptLanguage(acceptLanguage) ?? "en";
  const save = account && account.locale !== locale ? { locale, chosen: false } : null;
  return { locale, cookie: null, save };
}
