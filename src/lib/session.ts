import type { RequestEventBase } from "@qwik.dev/router";
import type { Auth } from "./auth";
import { applySetCookies } from "./set-cookie";

export type AuthSession = Awaited<ReturnType<Auth["api"]["getSession"]>>;

/** The session resolved by `plugin@auth.ts`, or `null` when nobody is signed in. */
export function currentSession(ev: Pick<RequestEventBase, "sharedMap">): AuthSession {
  return (ev.sharedMap.get("session") as AuthSession | undefined) ?? null;
}

/**
 * The signed-in user's UUID, the identity for `withUserContext`.
 * Better Auth's `user.id` is our `users.id`.
 */
export function currentUserId(ev: Pick<RequestEventBase, "sharedMap">): string | null {
  return currentSession(ev)?.user.id ?? null;
}

const NAME_CARD = "mochi_name_card";

/** The "how should we call you" card was answered or closed. The value is the user id: a browser can be shared. */
export function closeNameCard(ev: Pick<RequestEventBase, "cookie" | "url">, userId: string) {
  ev.cookie.set(NAME_CARD, userId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: ev.url.protocol === "https:",
    maxAge: [52, "weeks"],
  });
}

export function nameCardClosed(ev: Pick<RequestEventBase, "cookie">, userId: string): boolean {
  return ev.cookie.get(NAME_CARD)?.value === userId;
}

/** Copies the `Set-Cookie` headers of a Better Auth call onto the Qwik response (through Qwik's cookie jar). */
export function forwardSetCookies(ev: Pick<RequestEventBase, "cookie">, headers: Headers) {
  applySetCookies(ev, headers.getSetCookie());
}
