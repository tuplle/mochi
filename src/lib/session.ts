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

/** Copies the `Set-Cookie` headers of a Better Auth call onto the Qwik response (through Qwik's cookie jar). */
export function forwardSetCookies(ev: Pick<RequestEventBase, "cookie">, headers: Headers) {
  applySetCookies(ev, headers.getSetCookie());
}
