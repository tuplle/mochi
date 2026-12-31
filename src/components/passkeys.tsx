/**
 * Passkeys in the browser: sign-in on the login page and the card on the account page.
 * The Better Auth client talks to /api/auth/passkey/* and is loaded only on a click.
 */
import { component$, useSignal } from "@qwik.dev/core";
import type { ActionStore } from "@qwik.dev/router";
import { ConfirmAction } from "./confirm-action";
import { formatDay } from "~/lib/format-day";
import { m } from "~/lib/i18n/m";

const client = async () => {
  const [{ createAuthClient }, { passkeyClient }] = await Promise.all([
    import("better-auth/client"),
    import("@better-auth/passkey/client"),
  ]);
  return createAuthClient({ plugins: [passkeyClient()] });
};

const addError = (code: unknown, status: number | undefined) => {
  if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") return m.passkey_duplicate();
  return status === 429 ? m.passkey_too_many() : m.passkey_not_added();
};

export const PasskeySignIn = component$<{ redirectTo: string }>(({ redirectTo }) => {
  const message = useSignal("");
  const busy = useSignal(false);
  return (
    <>
      <button
        type="button"
        class="btn btn-soft btn-primary"
        disabled={busy.value}
        onClick$={async () => {
          if (!window.PublicKeyCredential) {
            message.value = m.passkey_unsupported();
            return;
          }
          message.value = "";
          busy.value = true;
          // it throws when the server or the client's own code cannot be reached
          const result = await client()
            .then((auth) => auth.signIn.passkey())
            .catch(() => ({ error: { status: 0 } }));
          // a full page load: the whole page depends on who is signed in
          if (!result?.error) return location.assign(redirectTo);
          busy.value = false;
          message.value = result.error.status === 429 ? m.passkey_too_many() : m.passkey_failed();
        }}
      >
        {m.passkey_sign_in()}
      </button>
      {message.value && (
        <div role="alert" class="alert alert-error">
          <span>{message.value}</span>
        </div>
      )}
    </>
  );
});

export interface PasskeyRow {
  id: string;
  label: string;
  /** ISO date */
  added: string;
}

export const PasskeyCard = component$<{ passkeys: PasskeyRow[]; remove: ActionStore<any, any, boolean> }>(
  ({ passkeys, remove }) => {
    const message = useSignal("");
    const stale = useSignal(false);
    const busy = useSignal(false);
    return (
      <div class="card bg-base-100 shadow-bloom mx-auto mt-4 w-full max-w-md">
        <div class="card-body gap-3">
          <h2 class="card-title">{m.passkey_title()}</h2>
          <p class="text-neutral">{m.passkey_intro()}</p>
          {passkeys.length > 0 && (
            <ul class="divide-base-300 divide-y">
              {passkeys.map((passkey) => (
                <li key={passkey.id} class="flex items-center justify-between gap-2 py-2">
                  <div>
                    <p class="font-medium">{passkey.label}</p>
                    <p class="text-neutral text-sm">
                      {m.passkey_added()} <time dateTime={passkey.added}>{formatDay(passkey.added)}</time>
                    </p>
                  </div>
                  <ConfirmAction
                    command={remove}
                    cmd="removePasskey"
                    fields={{ id: passkey.id }}
                    label={m.common_remove()}
                    ariaLabel={m.passkey_remove_named({ name: passkey.label, date: formatDay(passkey.added) })}
                    title={m.passkey_remove_ask()}
                    text={m.passkey_remove_text()}
                    confirm={m.common_remove()}
                  />
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            class="btn btn-soft btn-primary w-fit"
            disabled={busy.value}
            onClick$={async () => {
              if (!window.PublicKeyCredential) {
                message.value = m.passkey_unsupported();
                return;
              }
              message.value = "";
              stale.value = false;
              busy.value = true;
              const result = await client()
                .then((auth) => auth.passkey.addPasskey())
                .catch(() => ({ error: { status: 0 } }));
              if (!result.error) return location.reload();
              busy.value = false;
              const { status } = result.error;
              const code = "code" in result.error ? result.error.code : "";
              if (code === "SESSION_NOT_FRESH") {
                stale.value = true;
                return;
              }
              message.value = addError(code, status);
            }}
          >
            {m.passkey_add()}
          </button>
          {message.value && (
            <div role="alert" class="alert alert-error">
              <span>{message.value}</span>
            </div>
          )}
          {stale.value && (
            <div role="alert" class="alert alert-warning">
              <span>{m.passkey_stale()}</span>
              <button
                type="button"
                class="btn btn-soft btn-primary"
                onClick$={async () => {
                  await (await client()).signOut();
                  location.assign("/login/?redirectTo=%2Faccount%2F");
                }}
              >
                {m.passkey_sign_in_again()}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  },
);
