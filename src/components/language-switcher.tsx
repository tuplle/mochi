import { component$ } from "@qwik.dev/core";
import { useLocation } from "@qwik.dev/router";
import { currentLocale, m } from "~/lib/i18n/m";

/** Each language is named in itself, so these two are not translated. */
const NAMES = { en: "English", sk: "Slovenčina" } as const;

export const LanguageSwitcher = component$(() => {
  const loc = useLocation();
  const current = currentLocale();

  return (
    // a plain form, not `<Form>`: every text has to be rendered again
    <form method="post" action="/language/" class="flex flex-col items-center gap-1">
      <input type="hidden" name="redirectTo" value={loc.url.pathname + loc.url.search} />
      <div role="group" aria-label={m.language_label()} class="flex gap-2">
        {(["en", "sk"] as const).map((locale) => (
          <button
            key={locale}
            name="locale"
            value={locale}
            lang={locale}
            class={["btn", locale === current ? "btn-soft btn-primary" : "btn-ghost"]}
            aria-current={locale === current ? "true" : undefined}
          >
            {NAMES[locale]}
          </button>
        ))}
      </div>
      <p class="text-sm">{m.language_cookie_note()}</p>
    </form>
  );
});
