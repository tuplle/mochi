import { component$ } from "@qwik.dev/core";
import { Form, Link, routeAction$, routeLoader$, useLocation, type DocumentHead } from "@qwik.dev/router";
import { Mascot } from "~/components/mascot";
import { PasskeySignIn } from "~/components/passkeys";
import { callAuth } from "~/lib/auth";
import { getAuth } from "~/lib/auth.server";
import { m } from "~/lib/i18n/m";
import { loginUrl, safeRedirectPath } from "~/lib/redirect";
import { currentUserId, forwardSetCookies } from "~/lib/session";

const baseURL = (ev: { env: { get(k: string): string | undefined } }) => ev.env.get("BETTER_AUTH_URL") ?? "";

/** Better Auth sends a bad or used link back here. */
const signInError = (code: string | null) => (code === "429" ? m.login_error_rate() : m.login_error_link());

/** Which sign-in methods are configured, and where to go afterwards. */
export const useLoginOptions = routeLoader$((ev) => {
  const redirectTo = safeRedirectPath(ev.query.get("redirectTo"));
  if (currentUserId(ev)) throw ev.redirect(302, redirectTo);
  return {
    redirectTo,
    failed: ev.query.has("error") ? signInError(ev.query.get("error")) : null,
    google: !!(ev.env.get("GOOGLE_CLIENT_ID") && ev.env.get("GOOGLE_CLIENT_SECRET")),
    github: !!(ev.env.get("GITHUB_CLIENT_ID") && ev.env.get("GITHUB_CLIENT_SECRET")),
  };
});

export const useMagicLink = routeAction$(async (data, ev) => {
  const email = typeof data.email === "string" ? data.email.trim() : "";
  // the labels of the domain exclude the dot: no backtracking
  if (email.length > 254 || !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email))
    return { ok: false as const, message: m.login_error_email() };
  const redirectTo = safeRedirectPath(data.redirectTo);
  try {
    // through the handler, so the rate limiter applies (see callAuth)
    const res = await callAuth(
      getAuth(ev.env),
      baseURL(ev),
      "/api/auth/sign-in/magic-link",
      { email, callbackURL: redirectTo, errorCallbackURL: loginUrl(redirectTo) },
      ev.clientConn.ip ?? "",
    );
    if (res.status === 429) return { ok: false as const, message: m.error_too_many() };
    if (!res.ok) return { ok: false as const, message: m.login_error_send() };
  } catch (error) {
    console.error("magic link request failed:", (error as Error).message);
    return { ok: false as const, message: m.login_error_send() };
  }
  // The same answer whether or not the address is known.
  return { ok: true as const, message: m.login_sent() };
});

export const useSocialSignIn = routeAction$(async (data, ev) => {
  const provider = data.provider === "google" || data.provider === "github" ? data.provider : null;
  if (!provider) return { ok: false as const, message: m.login_error_provider() };
  const redirectTo = safeRedirectPath(data.redirectTo);
  const res = await callAuth(
    getAuth(ev.env),
    baseURL(ev),
    "/api/auth/sign-in/social",
    { provider, callbackURL: redirectTo, errorCallbackURL: loginUrl(redirectTo) },
    ev.clientConn.ip ?? "",
  );
  if (res.status === 429) return { ok: false as const, message: m.error_too_many() };
  const { url } = (res.ok ? await res.json() : {}) as { url?: string };
  if (!url) return { ok: false as const, message: m.login_error_unavailable() };
  forwardSetCookies(ev, res.headers); // the OAuth state cookie(s)
  throw ev.redirect(302, url);
});

export default component$(() => {
  const options = useLoginOptions();
  const magic = useMagicLink();
  const social = useSocialSignIn();
  const loc = useLocation();

  return (
    <div class="card bg-base-100 shadow-bloom mx-auto w-full max-w-md">
      <div class="card-body gap-4">
        <Mascot pose={magic.value?.ok ? "peeking" : "happy"} class="mx-auto w-28" />
        <h1 class="card-title justify-center text-2xl">{m.login_title()}</h1>

        {magic.value?.ok ? (
          <>
            {/* an alert, not an output: it appears with its text, which a screen reader would skip */}
            <div role="alert" class="alert alert-success">
              <span>{magic.value?.message}</span>
            </div>
            {/* a plain link: loading the page again brings the empty form back */}
            <a
              href={options.value.redirectTo === "/" ? "/login/" : loginUrl(options.value.redirectTo)}
              class="btn btn-ghost"
            >
              {m.login_send_another()}
            </a>
          </>
        ) : (
          <>
            <p class="text-neutral text-center">
              {loc.url.searchParams.get("redirectTo") ? m.login_continue() : m.login_intro()}
            </p>

            {options.value.failed && !magic.value && (
              <div role="alert" class="alert alert-warning">
                <span>{options.value.failed}</span>
              </div>
            )}

            <Form action={magic} class="flex flex-col gap-3">
              <input type="hidden" name="redirectTo" value={options.value.redirectTo} />
              <label class="input w-full">
                <span class="label">{m.field_email()}</span>
                <input type="email" name="email" required autocomplete="email" placeholder={m.login_email_example()} />
              </label>
              <button class="btn btn-primary">{m.login_submit()}</button>
            </Form>

            {magic.value && (
              <div role="alert" class="alert alert-error">
                <span>{magic.value?.message}</span>
              </div>
            )}
          </>
        )}

        <div class="divider my-0">{m.common_or()}</div>

        <PasskeySignIn redirectTo={options.value.redirectTo} />

        <Form action={social} class="grid gap-2 sm:auto-cols-fr sm:grid-flow-col">
          <input type="hidden" name="redirectTo" value={options.value.redirectTo} />
          {options.value.google && (
            <button class="btn btn-soft btn-primary" name="provider" value="google">
              {m.login_google()}
            </button>
          )}
          {options.value.github && (
            <button class="btn btn-soft btn-primary" name="provider" value="github">
              {m.login_github()}
            </button>
          )}
        </Form>
        {social.value && !social.value.ok && (
          <div role="alert" class="alert alert-error">
            <span>{social.value.message}</span>
          </div>
        )}

        <p class="text-neutral text-center text-sm">
          {m.login_privacy()}{" "}
          <Link href="/privacy/" class="link">
            {m.footer_privacy()}
          </Link>
        </p>
      </div>
    </div>
  );
});

export const head: DocumentHead = () => ({ title: m.login_meta() });
