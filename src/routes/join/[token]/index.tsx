import { component$ } from "@qwik.dev/core";
import { Form, Link, routeAction$, routeLoader$, type DocumentHead, type RequestHandler } from "@qwik.dev/router";
import { getDb } from "~/lib/db/server";
import { rateLimiter } from "~/lib/rate-limit";
import { EventDate } from "~/components/event-date";
import { PriorityBadge } from "~/components/priority";
import { WishIcon } from "~/components/wish-icon";
import { socialMeta } from "~/lib/social";
import { loginUrl } from "~/lib/redirect";
import { currentUserId } from "~/lib/session";
import { UserError, acceptShare, joinedListByToken, publicListByToken } from "~/lib/services/wishlist";

// Tokens are too long to guess; this keeps one visitor from hammering the database.
// This route is the only way to the token functions, so the limit sits here.
const allowLookup = rateLimiter(30, 60_000);

export const onRequest: RequestHandler = (ev) => {
  if (allowLookup(ev.clientConn.ip ?? "unknown")) return;
  ev.headers.set("retry-after", "60");
  throw ev.error(429, "Too many requests. Wait a minute and try again.");
};

/**
 * The share link is the onboarding funnel: the list can be looked at without an
 * account. Reservation status is never part of this page (the owner holds their
 * own links and could otherwise peek while signed out).
 */
export const useInvite = routeLoader$(async (ev) => {
  const db = getDb(ev.env);
  const userId = currentUserId(ev);
  const list = await publicListByToken(db, ev.params.token);
  if (!list) {
    // an accepted invitation is used up: the same link still takes that person to the list
    const joined = userId ? await joinedListByToken(db, userId, ev.params.token) : null;
    if (joined) throw ev.redirect(302, `/lists/${joined}/`);
    ev.status(404);
  }
  return { list, signedIn: !!userId, token: ev.params.token };
});

export const useJoin = routeAction$(async (_, ev) => {
  const userId = currentUserId(ev);
  if (!userId) throw ev.redirect(302, loginUrl(ev.url.pathname));
  let listId: string;
  try {
    listId = await acceptShare(getDb(ev.env), userId, ev.params.token);
  } catch (e) {
    if (e instanceof UserError) return { ok: false as const, message: e.message };
    throw e;
  }
  throw ev.redirect(302, `/lists/${listId}/`);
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
          <div class="flex flex-wrap gap-2">
            <Link href="/" class="btn w-fit">
              Go to Mochi
            </Link>
            {!signedIn && (
              <Link href={loginUrl(`/join/${token}/`)} class="btn btn-ghost w-fit">
                Already joined? Sign in
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div class="flex flex-col gap-4">
      <div>
        <h1 class="text-2xl font-bold">{list.title}</h1>
        <p class="opacity-70">{list.ownerName}'s wishlist</p>
        <EventDate date={list.eventDate} />
        {list.description && <p class="whitespace-pre-line break-words text-sm opacity-70">{list.description}</p>}
      </div>

      {list.items.length === 0 ? (
        <div class="rounded-box bg-base-100 p-6 text-center shadow-sm">Nothing on the list yet.</div>
      ) : (
        <ul class="list rounded-box bg-base-100 shadow-sm">
          {list.items.map((item) => (
            <li key={item.id} class="list-row">
              <WishIcon icon={item.icon} />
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
                <PriorityBadge priority={item.priority} />
                {item.price && <div class="text-sm opacity-70">€{item.price}</div>}
                {item.description && <div class="whitespace-pre-line break-words text-sm opacity-70">{item.description}</div>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div class="card bg-base-100 shadow-sm">
        <div class="card-body gap-3">
          <p>Join to reserve a gift or to split one with the others.</p>
          {list.invitation && (
            <p class="text-sm opacity-70">
              This invitation was sent to one e-mail address. Sign in with that address to join.
            </p>
          )}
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
              <span>
                {list.invitation && join.value.message === "This link is not valid any more."
                  ? "This account cannot accept the invitation. Sign in with the e-mail address that received it. If you already did, this invitation cannot be used."
                  : join.value.message}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

export const head: DocumentHead = ({ url }) => ({
  title: "Shared wishlist · Mochi",
  meta: [
    { name: "robots", content: "noindex" },
    ...socialMeta(url.origin, "A wishlist was shared with you", "See the wishes, then reserve a gift or split one with the others."),
  ],
});
