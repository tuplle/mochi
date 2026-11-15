import { component$ } from "@qwik.dev/core";
import { Form, Link, routeAction$, routeLoader$, type DocumentHead } from "@qwik.dev/router";
import { runCommand } from "~/lib/commands";
import { getDb } from "~/lib/db/server";
import { loginUrl } from "~/lib/redirect";
import { currentUserId } from "~/lib/session";
import { publicListByToken } from "~/lib/services/wishlist";

/**
 * The share link is the onboarding funnel: the list can be looked at without an
 * account. Reservation status is never part of this page (the owner holds their
 * own links and could otherwise peek while signed out).
 */
export const useInvite = routeLoader$(async (ev) => {
  const list = await publicListByToken(getDb(ev.env), ev.params.token);
  if (!list) ev.status(404);
  return { list, signedIn: !!currentUserId(ev), token: ev.params.token };
});

export const useJoin = routeAction$(async (_, ev) => {
  const userId = currentUserId(ev);
  if (!userId) throw ev.redirect(302, loginUrl(ev.url.pathname));
  const result = await runCommand(getDb(ev.env), userId, { cmd: "join", token: ev.params.token });
  if (result.ok && result.redirectTo) throw ev.redirect(302, result.redirectTo);
  return result;
});

export default component$(() => {
  const invite = useInvite();
  const join = useJoin();
  const { list, signedIn, token } = invite.value;

  if (!list) {
    return (
      <div class="card bg-base-100 shadow-sm">
        <div class="card-body">
          <h1 class="card-title">This link is not valid any more</h1>
          <p class="opacity-70">Ask the person who shared the list for a new link.</p>
          <Link href="/" class="btn w-fit">
            Go to Mochi
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div class="flex flex-col gap-4">
      <div>
        <h1 class="text-2xl font-bold">{list.title}</h1>
        <p class="opacity-70">{list.ownerName}'s wishlist</p>
        {list.description && <p class="text-sm opacity-70">{list.description}</p>}
      </div>

      {list.items.length === 0 ? (
        <div class="rounded-box bg-base-100 p-6 text-center shadow-sm">Nothing on the list yet.</div>
      ) : (
        <ul class="list rounded-box bg-base-100 shadow-sm">
          {list.items.map((item) => (
            <li key={item.id} class="list-row">
              <div>
                <div class="font-medium">
                  {item.url ? (
                    <a class="link" href={item.url} target="_blank" rel="noopener noreferrer nofollow">
                      {item.name}
                    </a>
                  ) : (
                    item.name
                  )}
                </div>
                {item.price && <div class="text-sm opacity-70">€{item.price}</div>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div class="card bg-base-100 shadow-sm">
        <div class="card-body gap-3">
          <p>Join to reserve a gift or to split one with the others.</p>
          {signedIn ? (
            <Form action={join}>
              <button class="btn btn-primary">Join this list</button>
            </Form>
          ) : (
            <Link href={loginUrl(`/join/${token}/`)} class="btn btn-primary w-fit">
              Sign in to join
            </Link>
          )}
          {join.value && !join.value.ok && (
            <div role="alert" class="alert alert-error">
              <span>{join.value.message}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

export const head: DocumentHead = { title: "Shared wishlist · Mochi" };
