import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink } from "better-auth/plugins/magic-link";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../../drizzle/schema";
import { mailHtml } from "./mail-html";
import { currentLocale, m } from "./i18n/m";
import type { EnvGetter, MailSender } from "./mail";
import { rateLimiter } from "./rate-limit";
import { sessionDays } from "./required-env";
import { cleanDisplayName } from "./services/account";

/**
 * Better Auth owns sign-up, sign-in and sessions. It connects as the dedicated
 * `mochi_auth` role, which can only touch `users`, `sessions`, `accounts`,
 * `verifications` and `passkeys`. The product tables are reached only through `mochi_app`
 * with RLS, using `session.user.id` as the identity (see src/lib/db/context.ts).
 */

/** A user without a verified e-mail is never created: e-mail is our identity key for invitations and linking. */
export function validateVerifiedEmail(data: { user: { email?: string | null; emailVerified?: boolean | null } }) {
  if (!data.user.email || data.user.emailVerified !== true) {
    return {
      error: "email_not_verified",
      errorDescription: "Your e-mail address must be verified by the sign-in provider.",
    };
  }
}

export function displayNameFromEmail(email: string): string {
  // cut to what `cleanDisplayName` accepts: an address can be longer
  return [...email.split("@")[0]].slice(0, 60).join("") || "Guest";
}

/** The name of a new account: what the sign-in provider says if it passes the rules, else one from the e-mail. */
export function initialDisplayName(name: string | null | undefined, email: string): string {
  try {
    return cleanDisplayName(name);
  } catch {
    return displayNameFromEmail(email);
  }
}

/** The app never uses provider tokens, so they are not stored (Better Auth would keep them unencrypted). */
export function stripProviderTokens<T extends Record<string, unknown>>(account: T): T {
  return {
    ...account,
    accessToken: null,
    refreshToken: null,
    idToken: null,
    accessTokenExpiresAt: null,
    refreshTokenExpiresAt: null,
  };
}

export interface AuthConfig {
  /** Connection string of the `mochi_auth` role. */
  databaseUrl: string;
  /** Public origin of the app, e.g. https://mochi.example.com */
  baseURL: string;
  secret: string;
  sendMail: MailSender;
  /** A session ends after this many days without use, see `sessionDays`. */
  sessionDays?: number;
  google?: { clientId: string; clientSecret: string };
  github?: { clientId: string; clientSecret: string };
}

export function createAuth(config: AuthConfig) {
  const pool = new Pool({ connectionString: config.databaseUrl });
  // an idle connection dies on a database restart; unhandled, that event kills the process
  pool.on("error", (error) => console.error("database connection lost (auth):", error.message));
  const db = drizzle({ client: pool });

  // Better Auth limits each visitor. These stop many visitors (or addresses) from mail-bombing
  // somebody and from using up the e-mail quota.
  // shortcut: in memory, one instance; a flood can use up the app's cap and hold back everybody's
  // sign-in e-mails for up to an hour: add a CAPTCHA if that ever happens
  const allowAddress = rateLimiter(5, 15 * 60_000);
  const allowSignInMail = rateLimiter(100, 60 * 60_000);
  // passkeys added in a loop must not use up the quota the sign-in e-mails need
  const allowPasskeyMail = rateLimiter(5, 24 * 60 * 60_000);

  const auth = betterAuth({
    appName: "Mochi",
    baseURL: config.baseURL,
    secret: config.secret,
    basePath: "/api/auth",
    trustedOrigins: [config.baseURL],

    database: drizzleAdapter(db, {
      provider: "pg",
      // a new user and its account are written together or not at all
      transaction: true,
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.accounts,
        verification: schema.verifications,
        passkey: schema.passkeys,
      },
    }),

    user: {
      // The core `name` field is stored in `users.display_name`.
      fields: { name: "displayName" },
      validateUserInfo: validateVerifiedEmail,
      // the session carries them; `input: false`: no endpoint of Better Auth writes them
      additionalFields: {
        locale: { type: "string", required: false, input: false },
        localeChosen: { type: "boolean", required: false, input: false, defaultValue: false },
        nameCardClosed: { type: "boolean", required: false, input: false, defaultValue: false },
      },
    },

    // Renaming goes through `updateDisplayName`; this endpoint would accept any name and image.
    disabledPaths: ["/update-user", "/passkey/update-passkey"],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // the app sends no name: a stranger could otherwise choose one for whoever clicks a sign-in
        // link, and a passkey would take free text of any length
        let name: unknown;
        if (ctx.path === "/passkey/generate-register-options") name = ctx.query?.name;
        else if (ctx.path === "/sign-in/magic-link" || ctx.path === "/passkey/verify-registration")
          name = ctx.body?.name;
        if (name !== undefined) throw new APIError("BAD_REQUEST", { message: "name is not accepted" });
      }),
      // whoever got into the account for a moment keeps the access with a passkey: tell its owner
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/passkey/verify-registration" || isAPIError(ctx.context.returned)) return;
        const user = ctx.context.session?.user;
        if (!user || !allowPasskeyMail(user.id)) return;
        const url = new URL("/account/", config.baseURL).href;
        const text = m.mail_passkey_text();
        const warning = m.mail_passkey_warning();
        void config
          .sendMail({
            to: user.email,
            subject: m.mail_passkey_subject(),
            text: `${text} ${warning}\n\n${url}`,
            html: mailHtml({
              lang: currentLocale(),
              title: m.mail_passkey_title(),
              paragraphs: [text, warning],
              button: { label: m.nav_account(), url },
            }),
          })
          .catch((error: unknown) => console.error("sending the passkey e-mail failed:", (error as Error).message));
      }),
    },

    // Same verified e-mail from another provider links to the existing user
    // (Better Auth only does this when the provider confirms the e-mail).
    // `trustedProviders` is deliberately NOT set: it would link unverified e-mails.
    account: { accountLinking: { enabled: true } },

    session: {
      expiresIn: 60 * 60 * 24 * (config.sessionDays ?? sessionDays(undefined)),
      // must stay shorter than `expiresIn`: a session is only extended this long after the last time
      updateAge: 60 * 60,
    },

    advanced: {
      database: { generateId: "uuid" },
      // Better Auth skips the Origin/callbackURL checks implicitly when NODE_ENV=test.
      // Never let that happen by accident: the checks are always on.
      disableOriginCheck: false,
    },
    rateLimit: {
      enabled: true,
      // the default, 100 in 10 seconds, would let anybody fill `verifications` with passkey
      // challenges and a signed-in user send themselves e-mail without end
      customRules: {
        "/passkey/generate-authenticate-options": { window: 60, max: 10 },
        "/passkey/verify-authentication": { window: 60, max: 10 },
        "/passkey/verify-registration": { window: 60, max: 5 },
      },
    },

    socialProviders: {
      ...(config.google ? { google: config.google } : {}),
      ...(config.github ? { github: config.github } : {}),
    },

    plugins: [
      // A passkey is a way back into an existing account, never a way to make one: registering
      // needs a session less than a day old (plugin and `freshAge` defaults).
      passkey({
        rpName: "Mochi",
        origin: new URL(config.baseURL).origin,
        // found without typing an address, and the only factor, so PIN or biometrics
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
      }),
      magicLink({
        expiresIn: 60 * 10,
        // whoever can read the database must not be able to sign in with a pending link
        storeToken: "hashed",
        sendMagicLink: ({ email, url }) => {
          // silently: the answer must not differ. The order matters, a capped address costs the app nothing.
          if (!allowAddress(email.toLowerCase()) || !allowSignInMail("app")) {
            console.warn("a sign-in e-mail was not sent: limit reached");
            return;
          }
          // Not awaited: the response time must not reveal whether sending worked or the user exists.
          void config
            .sendMail({
              to: email,
              subject: m.mail_signin_subject(),
              text: `${m.mail_signin_open()}\n\n${url}\n\n${m.mail_signin_ignore()}`,
              html: mailHtml({
                lang: currentLocale(),
                title: m.mail_signin_title(),
                paragraphs: [m.mail_signin_body()],
                button: { label: m.nav_sign_in(), url },
                footer: m.mail_signin_ignore(),
              }),
            })
            .catch((error: unknown) => console.error("sending the sign-in e-mail failed:", (error as Error).message));
        },
      }),
    ],

    databaseHooks: {
      user: {
        create: {
          before: async (user) => ({
            data: { ...user, name: initialDisplayName(user.name, user.email) },
          }),
        },
      },
      account: {
        create: {
          before: async (account) => ({ data: stripProviderTokens(account) }),
        },
        // every later sign-in hands over fresh tokens
        update: {
          before: async (account) => ({ data: stripProviderTokens(account) }),
        },
      },
    },
  });

  return { auth, pool };
}

export type Auth = ReturnType<typeof createAuth>["auth"];

/**
 * Calls a Better Auth POST endpoint THROUGH `auth.handler`, as a browser would.
 *
 * Do not use `auth.api.signInMagicLink(...)` & co. for anything reachable by
 * anonymous visitors: direct API calls skip the rate limiter (12 requests sent
 * 12 e-mails in a test), so a form wired to them is an e-mail bomb. Going
 * through the handler applies the rate limit and the Origin/callbackURL checks.
 * `clientIp` is the limiter's key.
 */
export function callAuth(
  auth: Auth,
  baseURL: string,
  path: string,
  body: unknown,
  clientIp: string,
): Promise<Response> {
  const origin = new URL(baseURL).origin;
  return auth.handler(
    new Request(new URL(path, origin), {
      method: "POST",
      headers: { "content-type": "application/json", origin, "x-forwarded-for": clientIp || "unknown" },
      body: JSON.stringify(body),
    }),
  );
}

/**
 * The same request with `x-forwarded-for` replaced by the address the server
 * sees. The limiter keys on that header, and a visitor can send any value.
 */
export function withClientIp(request: Request, clientIp: string | undefined): Request {
  const headers = new Headers(request.headers);
  headers.set("x-forwarded-for", clientIp || "unknown");
  return new Request(request, { headers });
}

/** Builds the config from the environment. Social providers are enabled only when both values are set. */
export function authConfigFromEnv(env: EnvGetter, sendMail: MailSender): AuthConfig {
  const required = (key: string) => {
    const value = env.get(key);
    if (!value) throw new Error(`${key} is not set (see .env.example)`);
    return value;
  };
  const provider = (idKey: string, secretKey: string) => {
    const clientId = env.get(idKey);
    const clientSecret = env.get(secretKey);
    return clientId && clientSecret ? { clientId, clientSecret } : undefined;
  };
  return {
    databaseUrl: required("DATABASE_URL_AUTH"),
    baseURL: required("BETTER_AUTH_URL"),
    secret: required("BETTER_AUTH_SECRET"),
    sendMail,
    sessionDays: sessionDays(env.get("SESSION_DAYS")),
    google: provider("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"),
    github: provider("GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"),
  };
}
