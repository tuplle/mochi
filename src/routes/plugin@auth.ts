import type { RequestHandler } from "@qwik.dev/router";
import { getAuth } from "~/lib/auth.server";
import { forwardSetCookies } from "~/lib/session";

/**
 * Runs before every route, loader, action and `server$` call: resolves the
 * Better Auth session once and exposes it as `sharedMap.get("session")`.
 * Read it with `currentUserId(ev)` from `~/lib/session`.
 */
export const onRequest: RequestHandler = async (ev) => {
  if (ev.pathname.startsWith("/api/auth/")) return; // the auth handler does its own session handling
  // No cookie, no session. The build prerenders /404.html through here, with nothing configured.
  if (!ev.request.headers.has("cookie")) return;

  const { headers, response } = await getAuth(ev.env).api.getSession({
    headers: ev.request.headers,
    returnHeaders: true,
  });
  ev.sharedMap.set("session", response);
  // The session cookie is refreshed (sliding expiry) while the user is active.
  forwardSetCookies(ev, headers);
};
