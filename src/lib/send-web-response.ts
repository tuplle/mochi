import type { RequestEventCommon } from "@qwik.dev/router";
import { applySetCookies } from "./set-cookie";

/**
 * Writes a Web `Response` (e.g. from `auth.handler`) to a Qwik request event.
 *
 * `requestEvent.send(response)` cannot be used: Qwik Router v2 stores the
 * *whole* `Set-Cookie` string (attributes included) as the cookie *value*,
 * which corrupts session cookies. Raw `Set-Cookie` headers cannot be appended
 * either (the Node adapter keeps only the last one, see ./set-cookie.ts), so the
 * cookies are parsed and set through Qwik's own cookie jar.
 */
export async function sendWebResponse(ev: RequestEventCommon, response: Response) {
  ev.status(response.status);
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() !== "set-cookie") ev.headers.set(key, value);
  });
  applySetCookies(ev, response.headers.getSetCookie());
  return ev.send(response.status, new Uint8Array(await response.arrayBuffer()));
}
