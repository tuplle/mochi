/**
 * Passkeys in the browser: sign-in on the login page and the card on the account page.
 * The Better Auth client talks to /api/auth/passkey/* and is loaded only on a click.
 */
import { component$, useSignal } from "@qwik.dev/core";
import type { ActionStore } from "@qwik.dev/router";
import { ConfirmAction } from "./confirm-action";
import { formatDay } from "~/lib/format-day";

const client = async () => {
  const [{ createAuthClient }, { passkeyClient }] = await Promise.all([
    import("better-auth/client"),
    import("@better-auth/passkey/client"),
  ]);
  return createAuthClient({ plugins: [passkeyClient()] });
};

const UNSUPPORTED = "This browser does not support passkeys.";
const TOO_MANY = "Too many tries. Wait a minute.";

const addError = (code: unknown, status: number | undefined) => {
  if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED")
    return "This device already has a passkey for your account.";
  return status === 429 ? TOO_MANY : "The passkey was not added.";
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
            message.value = UNSUPPORTED;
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
          message.value =
            result.error.status === 429
              ? TOO_MANY
              : "The passkey did not work or was cancelled. You can always sign in with an e-mail link.";
        }}
      >
        Sign in with a passkey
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
          <h2 class="card-title">Passkeys</h2>
          <p class="text-neutral">Sign in with your fingerprint, face or device PIN instead of an e-mail link.</p>
          {passkeys.length > 0 && (
            <ul class="divide-base-300 divide-y">
              {passkeys.map((passkey) => (
                <li key={passkey.id} class="flex items-center justify-between gap-2 py-2">
                  <div>
                    <p class="font-medium">{passkey.label}</p>
                    <p class="text-neutral text-sm">
                      Added <time dateTime={passkey.added}>{formatDay(passkey.added)}</time>
                    </p>
                  </div>
                  <ConfirmAction
                    command={remove}
                    cmd="removePasskey"
                    fields={{ id: passkey.id }}
                    label="Remove"
                    ariaLabel={`Remove ${passkey.label}, added ${formatDay(passkey.added)}`}
                    title="Remove this passkey?"
                    text="It will no longer sign you in. Delete it on your device too."
                    confirm="Remove"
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
                message.value = UNSUPPORTED;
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
            Add a passkey
          </button>
          {message.value && (
            <div role="alert" class="alert alert-error">
              <span>{message.value}</span>
            </div>
          )}
          {stale.value && (
            <div role="alert" class="alert alert-warning">
              <span>To add a passkey you need to have signed in within the last day.</span>
              <button
                type="button"
                class="btn btn-soft btn-primary"
                onClick$={async () => {
                  await (await client()).signOut();
                  location.assign("/login/?redirectTo=%2Faccount%2F");
                }}
              >
                Sign in again
              </button>
            </div>
          )}
        </div>
      </div>
    );
  },
);
