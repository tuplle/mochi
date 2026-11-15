import { createAuth, authConfigFromEnv, type Auth } from "./auth";
import { createMailSender, type EnvGetter } from "./mail";

let instance: Auth | undefined;

/**
 * Process-wide Better Auth instance (one connection pool). Pass Qwik's
 * `requestEvent.env`: in dev the `.env` file is exposed there, not on `process.env`.
 * Only import this file from server code (route handlers, loaders, actions).
 */
export function getAuth(env: EnvGetter): Auth {
  instance ??= createAuth(authConfigFromEnv(env, createMailSender(env))).auth;
  return instance;
}
