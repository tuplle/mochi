import { isDev } from "@qwik.dev/core/build";
import type { RequestHandler } from "@qwik.dev/router";
import { securityHeaders } from "~/lib/security-headers";

export const onRequest: RequestHandler = (ev) => {
  // the dev server injects inline scripts of its own, so scripts are restricted in the built app only
  const nonce = isDev ? undefined : crypto.randomUUID().replaceAll("-", "");
  // Qwik puts it on every script it renders
  ev.sharedMap.set("@nonce", nonce);
  // behind a proxy the protocol comes from ORIGIN
  const headers = securityHeaders({ https: ev.url.protocol === "https:", nonce });
  for (const [name, value] of Object.entries(headers)) ev.headers.set(name, value);
};
