import { component$ } from "@qwik.dev/core";
import { Link, routeAction$, routeLoader$, useLocation, type DocumentHead } from "@qwik.dev/router";
import { Celebration } from "~/components/celebration";
import { GuestView } from "~/components/guest-view";
import { Mascot } from "~/components/mascot";
import { OwnerView } from "~/components/owner-view";
import { Toast } from "~/components/toast";
import { mailPendingNotices } from "~/lib/auth.server";
import { runCommand } from "~/lib/commands";
import { getDb } from "~/lib/db/server";
import { createMailSender } from "~/lib/mail";
import { loginUrl } from "~/lib/redirect";
import { currentUserId } from "~/lib/session";
import { guestListView, listRole, ownerListView } from "~/lib/services/wishlist";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One loader, two completely separate query paths: the owner path never reads
 * reservations; the guest path is the only one that does.
 */
export const useListPage = routeLoader$(async (ev) => {
  const userId = currentUserId(ev);
  if (!userId) throw ev.redirect(302, loginUrl(ev.url.pathname));

  const listId = ev.params.id;
  const db = getDb(ev.env);
  const role = UUID_RE.test(listId) ? await listRole(db, userId, listId) : null;
  if (role === "owner") return { role, owner: await ownerListView(db, userId, listId), guest: null };
  if (role === "guest") return { role, owner: null, guest: await guestListView(db, userId, listId) };
  ev.status(404);
  return { role: "none" as const, owner: null, guest: null };
});

export const useCommand = routeAction$(async (data, ev) => {
  const userId = currentUserId(ev);
  if (!userId) throw ev.redirect(302, loginUrl(ev.url.pathname));
  const mailing = { send: createMailSender(ev.env), origin: ev.env.get("BETTER_AUTH_URL")! };
  const result = await runCommand(getDb(ev.env), userId, { ...data, listId: ev.params.id }, mailing);
  if (result.ok && data.cmd === "deleteList") mailPendingNotices(ev.env);
  if (result.ok && result.redirectTo) throw ev.redirect(302, result.redirectTo);
  return result;
});

export type CommandAction = ReturnType<typeof useCommand>;

export default component$(() => {
  const page = useListPage();
  const command = useCommand();
  const loc = useLocation();
  const { role, owner, guest } = page.value;

  if (role === "none" || (!owner && !guest)) {
    return (
      <div class="card bg-base-100 shadow-bloom mx-auto w-full max-w-md">
        <div class="card-body items-center gap-3 text-center">
          <Mascot pose="surprised" />
          <h1 class="card-title">List not found</h1>
          <p class="text-neutral">It may have been removed, or it is not shared with you.</p>
          <Link href="/" class="btn btn-primary">
            Back to my lists
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div class="mx-auto flex w-full max-w-3xl flex-col gap-4">
      {owner ? (
        <OwnerView view={owner} command={command} origin={loc.url.origin} />
      ) : (
        <GuestView view={guest!} command={command} />
      )}
      <Toast command={command} />
      {owner && <Celebration command={command} />}
    </div>
  );
});

export const head: DocumentHead = { title: "List · Mochi" };
