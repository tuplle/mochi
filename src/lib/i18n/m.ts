/**
 * The only way to the app's texts (`messages/*.json`). Importing it tells Paraglide where
 * the language comes from: the request on the server, `<html q:locale>` in the browser.
 *
 * Never call `m.*()` at module level: a module runs once on the server, for everybody.
 */
import { getLocale } from "@qwik.dev/core";
import { isServer } from "@qwik.dev/core/build";
import { overwriteGetLocale } from "~/paraglide/runtime";
import { toLocale, type Locale } from "./locale";

export { m } from "~/paraglide/messages";

export const currentLocale = (): Locale =>
  toLocale(isServer ? getLocale("en") : document.documentElement.getAttribute("q:locale"));

overwriteGetLocale(currentLocale);
