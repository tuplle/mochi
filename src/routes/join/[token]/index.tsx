import { component$ } from "@qwik.dev/core";
import { Form, Link, routeAction$, routeLoader$, type DocumentHead, type RequestHandler } from "@qwik.dev/router";
import { getDb } from "~/lib/db/server";
import { rateLimiter } from "~/lib/rate-limit";
import { EmptyState } from "~/components/empty-state";
import { EventDate } from "~/components/event-date";
import { Mascot } from "~/components/mascot";
import { WishIcon } from "~/components/wish-icon";
import { WishText } from "~/components/wish-text";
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

/** Holds the token of the list a signed-out visitor asked to join. */
const INTENT = "mochi_join";
const INTENT_PATH = "/join/";

/**
 * The visitor clicked "Sign in to join" and is back, signed in: finish the join.
 * Only the cookie that click set counts: opening a link alone must never join anybody.
 */
export const onGet: RequestHandler = async (ev) => {
  const userId = currentUserId(ev);
  if (!userId || ev.cookie.get(INTENT)?.value !== ev.params.token) return;
  ev.cookie.delete(INTENT, { path: INTENT_PATH });
  let listId: string;
  try {
    listId = await acceptShare(getDb(ev.env), userId, ev.params.token);
  } catch (e) {
    if (e instanceof UserError) return; // the page shows, and its button says why
    throw e;
  }
  throw ev.redirect(302, `/lists/${listId}/`);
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

export const useSignInToJoin = routeAction$((_, ev) => {
  ev.cookie.set(INTENT, ev.params.token, {
    path: INTENT_PATH,
    httpOnly: true,
    sameSite: "lax",
    secure: ev.url.protocol === "https:",
    maxAge: [30, "minutes"],
  });
  throw ev.redirect(302, loginUrl(`/join/${ev.params.token}/`));
});

export default component$(() => {
  const invite = useInvite();
  const join = useJoin();
  const signInToJoin = useSignInToJoin();
  const { list, signedIn, token } = invite.value;

  if (!list) {
    return (
      <div class="card bg-base-100 shadow-bloom mx-auto w-full max-w-md">
        <div class="card-body items-center gap-3 text-center">
          <Mascot pose="surprised" />
          <h1 class="card-title">This link is not valid any more</h1>
          <p class="text-neutral">Ask the person who shared the list for a new link.</p>
          <div class="flex flex-wrap justify-center gap-2">
            <Link href="/" class="btn btn-primary">
              Go to Mochi
            </Link>
            {!signedIn && (
              <Link href={loginUrl(`/join/${token}/`)} class="btn btn-ghost">
                Already joined? Sign in
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div class="mx-auto flex w-full max-w-3xl flex-col gap-4">
      {/* what the list is and what to do here, before the wishes */}
      <div class="card bg-base-100 shadow-bloom">
        <div class="card-body items-center gap-3 text-center wrap-anywhere">
          <Mascot pose="happy" class="w-28" />
          <div>
            <h1 class="text-2xl font-bold">{list.title}</h1>
            <p class="text-neutral">{list.ownerName}'s wishlist</p>
            <EventDate date={list.eventDate} />
          </div>
          {list.description && <div class="text-neutral whitespace-pre-line">{list.description}</div>}
          <p>Join to reserve a gift or to split one with the others.</p>
          {list.invitation && (
            <p class="text-neutral text-sm">
              This invitation was sent to one e-mail address. Sign in with that address to join.
            </p>
          )}
          {signedIn ? (
            <Form action={join}>
              <button class="btn btn-primary">Join this list</button>
            </Form>
          ) : (
            <Form action={signInToJoin}>
              <button class="btn btn-primary">Sign in to join</button>
            </Form>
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

      {list.items.length === 0 ? (
        <EmptyState pose="sleepy" title="Nothing on the list yet." />
      ) : (
        <ul class="flex flex-col gap-3">
          {list.items.map((item) => (
            <li key={item.id} class="card bg-base-100 shadow-bloom min-w-0">
              <div class="card-body flex-row gap-3 p-4">
                <WishIcon icon={item.icon} />
                <WishText item={item} class="min-w-0 flex-1" />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

export const head: DocumentHead = ({ url }) => ({
  title: "Shared wishlist · Mochi",
  meta: [
    { name: "robots", content: "noindex" },
    ...socialMeta(
      url.origin,
      "A wishlist was shared with you",
      "See the wishes, then reserve a gift or split one with the others.",
    ),
  ],
});
