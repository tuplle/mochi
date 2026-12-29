import type { RequestHandler } from "@qwik.dev/router";
import { withClientIp } from "~/lib/auth";
import { getAuth } from "~/lib/auth.server";
import { sendWebResponse } from "~/lib/send-web-response";

/** Mounts Better Auth at /api/auth/*: sign-in, callbacks, magic-link verification, sign-out. */
export const onRequest: RequestHandler = async (ev) => {
  const response = await getAuth(ev.env).handler(withClientIp(ev.request, ev.clientConn.ip));
  // somebody who followed a link must not be left with the endpoint's JSON or an empty page
  const followed = ev.method === "GET" && ev.request.headers.get("accept")?.includes("text/html");
  if (followed && response.status >= 400)
    throw ev.redirect(302, `/login/?error=${response.status === 429 ? 429 : "failed"}`);
  throw await sendWebResponse(ev, response);
};
