import { component$, Slot } from "@qwik.dev/core";
import { Form, Link, routeAction$, routeLoader$ } from "@qwik.dev/router";
import { getAuth } from "~/lib/auth.server";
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

export default component$(() => {
  const viewer = useViewer();
  const signOut = useSignOut();

  return (
    <div class="min-h-screen bg-base-200">
      <div class="navbar bg-base-100 shadow-sm">
        <div class="flex-1">
          <Link href="/" class="btn btn-ghost text-xl">
            Mochi
          </Link>
        </div>
        <div class="flex-none items-center gap-2">
          {viewer.value ? (
            <>
              <span class="hidden text-sm opacity-70 sm:inline">{viewer.value.name}</span>
              <Form action={signOut}>
                <button class="btn btn-ghost btn-sm">Sign out</button>
              </Form>
            </>
          ) : (
            <Link href="/login/" class="btn btn-sm">
              Sign in
            </Link>
          )}
        </div>
      </div>
      <main class="mx-auto w-full max-w-3xl p-4 sm:p-6">
        <Slot />
      </main>
    </div>
  );
});
