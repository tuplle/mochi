import { getAuthenticatorName } from "@better-auth/passkey";
import { component$ } from "@qwik.dev/core";
import { Form, routeAction$, routeLoader$, type DocumentHead, type RequestHandler } from "@qwik.dev/router";
import { isAPIError } from "better-auth/api";
import { ConfirmAction } from "~/components/confirm-action";
import { NameForm } from "~/components/name-form";
import { PasskeyCard } from "~/components/passkeys";
import { Toast } from "~/components/toast";
import { getAuth, mailPendingNotices } from "~/lib/auth.server";
import type { CommandResult } from "~/lib/commands";
import { getDb } from "~/lib/db/server";
import { loginUrl } from "~/lib/redirect";
import { eraseAccount } from "~/lib/services/account";
import { currentUserId, forwardSetCookies } from "~/lib/session";
import { useRename, useSignOut, useViewer } from "../layout";

export const onRequest: RequestHandler = (ev) => {
  if (!currentUserId(ev)) throw ev.redirect(302, loginUrl("/account/"));
};

export const usePasskeys = routeLoader$(async (ev) => {
  if (!currentUserId(ev)) return [];
  const passkeys = await getAuth(ev.env).api.listPasskeys({ headers: ev.request.headers });
  return passkeys.map(({ id, aaguid, createdAt }) => ({
    id,
    // the kind of authenticator, where it says so
    label: getAuthenticatorName(aaguid) ?? "Passkey",
    added: new Date(createdAt).toISOString().slice(0, 10),
  }));
});

export const useRemovePasskey = routeAction$(async (data, ev): Promise<CommandResult> => {
  if (!currentUserId(ev)) throw ev.redirect(302, loginUrl("/account/"));
  try {
    // the endpoint refuses a passkey of somebody else
    const id = typeof data.id === "string" ? data.id : "";
    await getAuth(ev.env).api.deletePasskey({ body: { id }, headers: ev.request.headers });
  } catch (error) {
    if (isAPIError(error)) return { ok: false, message: "That passkey is already gone." };
    throw error;
  }
  return { ok: true, message: "Passkey removed." };
});

export const useDeleteAccount = routeAction$(async (_, ev) => {
  const userId = currentUserId(ev);
  if (!userId) throw ev.redirect(302, loginUrl("/account/"));
  await eraseAccount(getDb(ev.env), userId);
  mailPendingNotices(ev.env);
  // the sessions are gone already; this clears the cookies
  const { headers } = await getAuth(ev.env).api.signOut({ headers: ev.request.headers, returnHeaders: true });
  forwardSetCookies(ev, headers);
  throw ev.redirect(302, "/");
});

export default component$(() => {
  const viewer = useViewer();
  const rename = useRename();
  const deleteAccount = useDeleteAccount();
  const signOut = useSignOut();
  const passkeys = usePasskeys();
  const removePasskey = useRemovePasskey();

  return (
    <>
      <div class="card bg-base-100 shadow-bloom mx-auto w-full max-w-md">
        <div class="card-body gap-4">
          <h1 class="card-title text-2xl">Account</h1>
          <NameForm rename={rename} value={viewer.value?.name ?? ""} />
          <p class="text-neutral">
            People on your lists see this name. Gifts already received keep the name you had then.
          </p>
          {/* a full page load: nothing of the signed-in state may stay on screen */}
          <Form action={signOut} reloadDocument>
            <button class="btn btn-soft btn-primary">Sign out</button>
          </Form>
        </div>
      </div>
      <PasskeyCard passkeys={passkeys.value} remove={removePasskey} />
      <div class="card bg-base-100 shadow-bloom mx-auto mt-4 w-full max-w-md">
        <div class="card-body gap-3">
          <h2 class="card-title">Your data</h2>
          <p class="text-neutral">Everything Mochi keeps about you, as a JSON file.</p>
          <a href="/account/export/" class="btn btn-soft btn-primary w-fit" download="mochi-export.json">
            Download my data
          </a>
        </div>
      </div>
      <div class="card bg-base-100 shadow-bloom mx-auto mt-4 w-full max-w-md">
        <div class="card-body gap-3">
          <h2 class="card-title">Delete account</h2>
          <p class="text-neutral">
            Your e-mail and name are removed and your lists are deleted. Gifts you share with others are handed over.
          </p>
          <div>
            <ConfirmAction
              command={deleteAccount}
              cmd="deleteAccount"
              buttonClass="btn btn-error btn-outline"
              label="Delete my account"
              title="Delete your account?"
              text="Download your data first if you want to keep it. This cannot be undone."
              confirm="Delete account"
              reloadDocument
            />
          </div>
        </div>
      </div>
      <Toast command={rename} />
      <Toast command={removePasskey} />
    </>
  );
});

export const head: DocumentHead = { title: "Account · Mochi" };
