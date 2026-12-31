/** Numbers and names as each language writes them. `locale` is the request's unless given. */
import { INTL_LOCALE } from "../format-day";
import { currentLocale, m } from "./m";

/** "€499.00" or "499,00 €". `price` is what the database holds: digits with a dot. */
export const formatPrice = (price: string, locale = currentLocale()): string =>
  new Intl.NumberFormat(INTL_LOCALE[locale], { style: "currency", currency: "EUR" }).format(Number(price));

/** The saved price as it is typed into the form; either decimal mark is accepted back. */
export const priceForInput = (price: string | null | undefined, locale = currentLocale()): string | null => {
  if (price == null) return null;
  return locale === "sk" ? price.replace(".", ",") : price;
};

/** "33.33%" or "33,33 %". */
export const formatPercent = (share: number, locale = currentLocale()): string =>
  locale === "en" ? `${share}%` : `${new Intl.NumberFormat(INTL_LOCALE[locale]).format(share)}\u00a0%`;

/** A person's name as shown to others: the app's own stand-ins are translated, chosen names never. */
export const personName = (name: string | null, locale = currentLocale()): string => {
  // what `erase_my_account()` writes
  if (name === "Deleted user") return m.person_deleted({}, { locale });
  return name ?? m.person_someone({}, { locale });
};
