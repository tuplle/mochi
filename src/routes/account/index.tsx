import { component$ } from "@qwik.dev/core";
import { Form, routeAction$, type DocumentHead, type RequestHandler } from "@qwik.dev/router";
import { ConfirmAction } from "~/components/confirm-action";
import { NameForm } from "~/components/name-form";
import { Toast } from "~/components/toast";
import { getAuth, mailPendingNotices } from "~/lib/auth.server";
import { getDb } from "~/lib/db/server";
import { loginUrl } from "~/lib/redirect";
import { eraseAccount } from "~/lib/services/account";
import { currentUserId, forwardSetCookies } from "~/lib/session";
import { useRename, useSignOut, useViewer } from "../layout";

export const onRequest: RequestHandler = (ev) => {
  if (!currentUserId(ev)) throw ev.redirect(302, loginUrl("/account/"));
};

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
    </>
  );
});

export const head: DocumentHead = { title: "Account · Mochi" };
