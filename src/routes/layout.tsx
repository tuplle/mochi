import { component$, Slot } from "@qwik.dev/core";
import { Link, routeAction$, routeLoader$, useLocation } from "@qwik.dev/router";
import { CircleUserRound, Gift, History, Users } from "lucide-static";
import { Icon } from "~/components/icon";
import { LanguageSwitcher } from "~/components/language-switcher";
import { getAuth } from "~/lib/auth.server";
import type { CommandResult } from "~/lib/commands";
import { getDb } from "~/lib/db/server";
import { m } from "~/lib/i18n/m";
import { invitePath, loginUrl } from "~/lib/redirect";
import { markNameCardClosed, updateDisplayName } from "~/lib/services/account";
import { UserError } from "~/lib/services/wishlist";
import { currentSession, forwardSetCookies } from "~/lib/session";

/** Who is looking at the page (name only; no e-mail is serialized into the HTML). */
export const useViewer = routeLoader$((ev) => {
  const session = currentSession(ev);
  return session ? { name: session.user.name } : null;
});

export const useSignOut = routeAction$(async (_, ev) => {
  const { headers } = await getAuth(ev.env).api.signOut({ headers: ev.request.headers, returnHeaders: true });
  forwardSetCookies(ev, headers);
  throw ev.redirect(302, "/");
});

/** Used by the account page and by the card on the home page. */
export const useRename = routeAction$(async (data, ev): Promise<CommandResult> => {
  const session = currentSession(ev);
  if (!session) throw ev.redirect(302, loginUrl("/account/"));
  try {
    // the loaders run again in this request: without this they would still show the old name
    session.user.name = await updateDisplayName(getDb(ev.env), session.user.id, data.name);
  } catch (e) {
    if (e instanceof UserError) return { ok: false, message: e.message };
    throw e;
  }
  await markNameCardClosed(getDb(ev.env), session.user.id);
  session.user.nameCardClosed = true;
  return { ok: true, message: m.ok_name_saved() };
});

/** Only finds the way to the invitation page, which has the rate limit; the token is not looked up here. */
export const useOpenLink = routeAction$((data, ev) => {
  const path = invitePath(data.link, ev.url.origin);
  if (path) throw ev.redirect(302, path);
  return ev.fail(400, {});
});

/**
 * The places of a signed-in user: a menu on a wide screen, a bar at the bottom of a phone.
 * A function, not a constant: the built chunks import each other, so a module-level list could
 * be filled before the icons are there, and a phone lost the icon on the first navigation.
 */
const places = () => [
  { href: "/", label: m.nav_my_lists(), short: m.nav_my_lists(), icon: Gift },
  { href: "/shared/", label: m.nav_shared(), short: m.nav_shared_short(), icon: Users },
  { href: "/activity/", label: m.nav_activity(), short: m.nav_activity(), icon: History },
];

export default component$(() => {
  const viewer = useViewer();
  const path = useLocation().url.pathname;

  return (
    <div class="bg-base-200 flex min-h-screen flex-col pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
      <header class="navbar bg-base-100 gap-2 shadow-sm">
        {/* start and end are equally wide, which puts the menu in the middle of the screen */}
        <div class="navbar-start">
          <Link href="/" class="btn btn-ghost gap-2 px-2 text-xl font-extrabold">
            <img src="/favicon.svg" alt="" width={36} height={36} class="size-9" />
            <span>Mochi</span>
          </Link>
        </div>
        {viewer.value && (
          <div class="navbar-center max-md:hidden">
            <nav aria-label={m.nav_main()}>
              <ul class="menu menu-horizontal gap-1 py-0">
                {places().map((place) => (
                  <li key={place.href}>
                    <Link
                      href={place.href}
                      class={[
                        // `!`: daisyUI takes the outline of a menu item away, so keyboard users cannot see where they are
                        "focus-visible:outline-primary py-2.5 focus-visible:outline-2 focus-visible:outline-solid!",
                        path === place.href && "menu-active bg-info text-info-content font-bold shadow-none",
                      ]}
                      aria-current={path === place.href ? "page" : undefined}
                    >
                      {place.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        )}
        <div class="navbar-end">
          {viewer.value ? (
            <Link href="/account/" class="btn btn-ghost px-2" title={m.nav_account()}>
              <Icon svg={CircleUserRound} class="size-6" />
              {/* `?.`: Qwik reads this on its own when the session ends, before the branch is gone */}
              <span class="max-w-24 truncate lg:max-w-40">{viewer.value?.name}</span>
            </Link>
          ) : (
            <Link href="/login/" class="btn btn-soft btn-primary">
              {m.nav_sign_in()}
            </Link>
          )}
        </div>
      </header>
      <main class="mx-auto w-full max-w-5xl grow p-4 sm:p-6">
        <Slot />
      </main>
      {/* room for the bottom bar, which would otherwise lie over the links */}
      <footer
        class={[
          "footer footer-center text-neutral grid-flow-row gap-3 p-4",
          viewer.value && "max-md:pb-[calc(6rem+env(safe-area-inset-bottom))]",
        ]}
      >
        <LanguageSwitcher />
        <nav class="flex gap-4">
          {/* AGPL: whoever runs the app offers its source to the people who use it */}
          <a class="link link-hover" href="https://github.com/tuplle/mochi">
            {m.footer_source()}
          </a>
          <Link href="/privacy/" class="link link-hover">
            {m.footer_privacy()}
          </Link>
        </nav>
      </footer>
      {viewer.value && (
        <nav class="dock md:hidden" aria-label={m.nav_main()}>
          {places().map((place) => (
            <Link
              key={place.href}
              href={place.href}
              class={path === place.href ? "dock-active text-primary" : "text-neutral"}
              aria-current={path === place.href ? "page" : undefined}
            >
              <Icon svg={place.icon} class="size-6" />
              <span class="dock-label">{place.short}</span>
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
});
