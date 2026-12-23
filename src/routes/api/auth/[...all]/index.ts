import type { RequestHandler } from "@qwik.dev/router";
import { withClientIp } from "~/lib/auth";
import { getAuth } from "~/lib/auth.server";
import { sendWebResponse } from "~/lib/send-web-response";

/** Mounts Better Auth at /api/auth/*: sign-in, callbacks, magic-link verification, sign-out. */
export const onRequest: RequestHandler = async (ev) => {
  const response = await getAuth(ev.env).handler(withClientIp(ev.request, ev.clientConn.ip));
  throw await sendWebResponse(ev, response);
};
