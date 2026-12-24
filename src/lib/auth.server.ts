import { createAuth, authConfigFromEnv, type Auth } from "./auth";
import { createMailSender, type EnvGetter } from "./mail";
import { sendNoticeMails } from "./notice-mail";

let instance: ReturnType<typeof createAuth> | undefined;

const init = (env: EnvGetter) => (instance ??= createAuth(authConfigFromEnv(env, createMailSender(env))));

/**
 * Process-wide Better Auth instance (one connection pool). Pass Qwik's
 * `requestEvent.env`: in dev the `.env` file is exposed there, not on `process.env`.
 * Only import this file from server code (route handlers, loaders, actions).
 */
export function getAuth(env: EnvGetter): Auth {
  return init(env).auth;
}

/** The pool of the `mochi_auth` role, the only one that knows e-mail addresses. */
export function getAuthPool(env: EnvGetter) {
  return init(env).pool;
}

/** Sends the queued e-mails. Not awaited: the response time must not tell how many people had a gift. */
export function mailPendingNotices(env: EnvGetter): void {
  void sendNoticeMails(getAuthPool(env), createMailSender(env)).catch((error: unknown) =>
    console.error("the notice e-mails failed:", (error as Error).message),
  );
}
