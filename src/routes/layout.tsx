import { component$, Slot } from "@qwik.dev/core";
import { Form, Link, routeAction$, routeLoader$ } from "@qwik.dev/router";
import { getAuth } from "~/lib/auth.server";
import type { CommandResult } from "~/lib/commands";
import { getDb } from "~/lib/db/server";
import { loginUrl } from "~/lib/redirect";
import { updateDisplayName } from "~/lib/services/account";
import { UserError } from "~/lib/services/wishlist";
import { closeNameCard, currentSession, forwardSetCookies } from "~/lib/session";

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
  closeNameCard(ev, session.user.id);
  return { ok: true, message: "Name saved." };
});

export default component$(() => {
  const viewer = useViewer();
  const signOut = useSignOut();

  return (
    <div class="bg-base-200 flex min-h-screen flex-col">
      <div class="navbar bg-base-100 shadow-sm">
        <div class="flex-1">
          <Link href="/" class="btn btn-ghost text-xl">
            Mochi
          </Link>
        </div>
        <div class="flex flex-none items-center sm:gap-2">
          {viewer.value ? (
            <>
              <Link href="/activity/" class="btn btn-ghost btn-sm px-2 sm:px-3">
                Activity
              </Link>
              <Link href="/account/" class="btn btn-ghost btn-sm px-2 sm:px-3" title="Your account">
                <span class="max-w-16 truncate sm:max-w-32">{viewer.value.name}</span>
              </Link>
              {/* a full page load: nothing of the signed-in state may stay on screen */}
              <Form action={signOut} reloadDocument>
                <button class="btn btn-ghost btn-sm px-2 sm:px-3">Sign out</button>
              </Form>
            </>
          ) : (
            <Link href="/login/" class="btn btn-sm">
              Sign in
            </Link>
          )}
        </div>
      </div>
      <main class="mx-auto w-full max-w-3xl grow p-4 sm:p-6">
        <Slot />
      </main>
      <footer class="footer footer-horizontal footer-center text-base-content/60 p-4">
        <nav class="flex gap-4">
          {/* AGPL: whoever runs the app offers its source to the people who use it */}
          <a class="link link-hover" href="https://github.com/tuplle/mochi">
            Source code
          </a>
          <Link href="/privacy/" class="link link-hover">
            Privacy
          </Link>
        </nav>
      </footer>
    </div>
  );
});
