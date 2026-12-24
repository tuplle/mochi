import { component$ } from "@qwik.dev/core";
import { Form, Link, routeAction$, routeLoader$, useLocation, type DocumentHead } from "@qwik.dev/router";
import { Celebration } from "~/components/celebration";
import { ConfirmAction } from "~/components/confirm-action";
import { EditDialog } from "~/components/edit-dialog";
import { EventDate, EventDateField } from "~/components/event-date";
import { QrCode } from "~/components/qr-code";
import { Toast } from "~/components/toast";
import { WishFields } from "~/components/wish-fields";
import { WishIcon } from "~/components/wish-icon";
import { WishText } from "~/components/wish-text";
import { mailPendingNotices } from "~/lib/auth.server";
import { runCommand } from "~/lib/commands";
import { getDb } from "~/lib/db/server";
import { createMailSender } from "~/lib/mail";
import { loginUrl } from "~/lib/redirect";
import { currentUserId } from "~/lib/session";
import {
  guestListView,
  listRole,
  ownerListView,
  type GuestItem,
  type GuestListView,
  type OwnerListView,
} from "~/lib/services/wishlist";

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

type CommandAction = ReturnType<typeof useCommand>;

export default component$(() => {
  const page = useListPage();
  const command = useCommand();
  const loc = useLocation();
  const { role, owner, guest } = page.value;

  if (role === "none" || (!owner && !guest)) {
    return (
      <div class="card bg-base-100 shadow-sm">
        <div class="card-body">
          <h1 class="card-title">List not found</h1>
          <p class="opacity-70">It may have been removed, or it is not shared with you.</p>
          <Link href="/" class="btn w-fit">
            Back to my lists
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div class="flex flex-col gap-4">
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

// ============================================================================
// Owner view: items, sharing, received gifts. There is deliberately nothing
// about reservations in here (and nothing to show: the data is not loaded).
// ============================================================================
const OwnerView = component$<{ view: OwnerListView; command: CommandAction; origin: string }>(
  ({ view, command, origin }) => {
    const hasLink = view.links.some((l) => l.status === "pending");
    const shared = hasLink || view.invitations.length > 0;
    return (
      <>
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h1 class="text-2xl font-bold break-words">{view.list.title}</h1>
            <EventDate date={view.list.eventDate} />
            {view.list.description && <p class="break-words whitespace-pre-line opacity-70">{view.list.description}</p>}
          </div>
          <EditDialog command={command} cmd="editList" label="Edit list" title="Edit list">
            <input
              class="input w-full sm:col-span-2"
              type="text"
              name="title"
              required
              maxLength={120}
              pattern=".*\S.*"
              title="Give the list a title"
              aria-label="Title"
              value={view.list.title}
              data-saved={view.list.title}
            />
            <EventDateField saved={view.list.eventDate} />
            <textarea
              class="textarea w-full sm:col-span-2"
              name="description"
              maxLength={1000}
              aria-label="Description"
              placeholder="Description (optional)"
              value={view.list.description ?? ""}
              data-saved={view.list.description ?? ""}
            />
          </EditDialog>
        </div>

        <section class="card bg-base-100 shadow-sm">
          <div class="card-body gap-3">
            <h2 class="card-title">Add a wish</h2>
            <Form
              action={command}
              class="grid gap-3 sm:grid-cols-2"
              spaReset
              // reset() leaves radios drawn in the browser unchecked: Qwik sets `checked`, not the default
              onSubmitCompleted$={(_, form) => {
                for (const radio of form.querySelectorAll<HTMLInputElement>("[data-default]")) radio.checked = true;
              }}
            >
              <input type="hidden" name="cmd" value="addItem" />
              <WishFields />
              <button class="btn btn-primary sm:col-span-2">Add to list</button>
            </Form>
          </div>
        </section>

        {view.items.length === 0 ? (
          <div class="rounded-box bg-base-100 p-6 text-center shadow-sm">
            <p class="font-medium">Your list is empty</p>
            <p class="text-sm opacity-70">Add your first wish above.</p>
          </div>
        ) : (
          <ul class="list rounded-box bg-base-100 shadow-sm">
            {view.items.map((item) => (
              <li key={item.id} class="list-row items-center">
                <WishIcon icon={item.icon} />
                <WishText item={item} class="list-col-grow" />
                {/* on a phone the buttons go under the wish, so the name keeps the width */}
                <div class="max-sm:list-col-wrap flex flex-wrap justify-end gap-1">
                  <EditDialog
                    command={command}
                    cmd="editItem"
                    fields={{ itemId: item.id }}
                    label="Edit"
                    ariaLabel={`Edit ${item.name}`}
                    title="Edit wish"
                  >
                    <WishFields item={item} />
                  </EditDialog>
                  <ConfirmAction
                    command={command}
                    cmd="receive"
                    fields={{ itemId: item.id }}
                    buttonClass="btn btn-sm"
                    label="I received it"
                    title={`Did you receive “${item.name}”?`}
                    text="It moves to your received gifts, with the names of anyone who chipped in. This cannot be undone."
                    confirm="Yes, I received it"
                  />
                  <ConfirmAction
                    command={command}
                    cmd="removeItem"
                    fields={{ itemId: item.id }}
                    label="Remove"
                    ariaLabel={`Remove ${item.name}`}
                    title={`Remove “${item.name}”?`}
                    text="It disappears for everyone on the list. This cannot be undone."
                    confirm="Remove wish"
                  />
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* After the first items the owner is nudged to share. */}
        <section
          class={
            view.items.length >= 1 && !shared
              ? "card bg-base-100 ring-primary shadow-sm ring-2"
              : "card bg-base-100 shadow-sm"
          }
        >
          <div class="card-body gap-3">
            <h2 class="card-title">Share this list</h2>
            <p class="text-sm opacity-70">
              Anyone with the link can look at the list. They sign in only when they want to reserve something. You will
              not see what they reserve.
            </p>
            {view.links
              .filter((l) => l.status === "pending")
              .map((l) => (
                <div key={l.id} class="join w-full">
                  <input
                    class="input join-item w-full"
                    readOnly
                    value={`${origin}/join/${l.token}`}
                    aria-label="Share link"
                    onFocus$={(_, el) => el.select()}
                  />
                  <QrCode id={`qr-${l.id}`} url={`${origin}/join/${l.token}`} />
                  <ConfirmAction
                    command={command}
                    cmd="revokeLink"
                    fields={{ linkId: l.id }}
                    buttonClass="btn join-item"
                    label="Revoke"
                    title="Revoke this link?"
                    text="Nobody new can join with it. People who already joined keep the list."
                    confirm="Revoke link"
                  />
                </div>
              ))}
            <Form action={command}>
              <input type="hidden" name="cmd" value="createLink" />
              <button class={hasLink ? "btn btn-sm" : "btn btn-primary"}>
                {hasLink ? "Create another link" : "Create a share link"}
              </button>
            </Form>

            <div class="divider my-0">or</div>
            <p class="text-sm opacity-70">
              Send an invitation that only the person with that e-mail address can accept.
            </p>
            <Form action={command} class="join w-full" spaReset>
              <input type="hidden" name="cmd" value="invite" />
              <input
                class="input join-item w-full"
                type="email"
                name="email"
                required
                maxLength={254}
                placeholder="anna@example.com"
                aria-label="E-mail address to invite"
              />
              <button class="btn join-item">Invite</button>
            </Form>
            {view.invitations.length > 0 && (
              <ul class="list">
                {view.invitations.map((i) => (
                  <li key={i.id} class="list-row items-center px-0">
                    <div class="list-col-grow min-w-0">
                      <div class="break-all">{i.email}</div>
                      <div class="text-xs opacity-60">Not accepted yet</div>
                    </div>
                    <ConfirmAction
                      command={command}
                      cmd="revokeLink"
                      fields={{ linkId: i.id }}
                      label="Withdraw"
                      ariaLabel={`Withdraw the invitation for ${i.email}`}
                      title="Withdraw this invitation?"
                      text="The link in the e-mail stops working."
                      confirm="Withdraw invitation"
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {view.people.length > 0 && (
          <section class="card bg-base-100 shadow-sm">
            <div class="card-body gap-3">
              <h2 class="card-title">People on this list</h2>
              <ul class="list">
                {view.people.map((person) => (
                  <li key={person.userId} class="list-row items-center">
                    <div class="list-col-grow">{person.name}</div>
                    <ConfirmAction
                      command={command}
                      cmd="removeMember"
                      fields={{ userId: person.userId }}
                      label="Remove"
                      ariaLabel={`Remove ${person.name}`}
                      title={`Remove ${person.name}?`}
                      text="They cannot join this list again. Revoke the link too if strangers have it."
                      confirm={`Remove ${person.name}`}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {view.received.length > 0 && (
          <details class="collapse-arrow bg-base-100 collapse shadow-sm">
            <summary class="collapse-title font-medium">Received gifts ({view.received.length})</summary>
            <div class="collapse-content">
              <ul class="list">
                {view.received.map((r) => (
                  <li key={r.id} class="list-row">
                    <WishIcon icon={r.icon} />
                    <div>
                      <div class="font-medium">{r.name}</div>
                      {r.clearedAt && <div class="text-xs opacity-60">{r.clearedAt.slice(0, 10)}</div>}
                      {r.contributors.length > 0 && (
                        <div class="text-sm opacity-70">From {r.contributors.join(", ")}</div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        )}

        <div class="pt-2">
          <ConfirmAction
            command={command}
            cmd="deleteList"
            buttonClass="btn btn-ghost btn-sm text-error"
            label="Delete this list"
            title={`Delete “${view.list.title}”?`}
            text="Every wish and received gift on it is deleted for everyone, and the share links stop working. This cannot be undone."
            confirm="Delete list"
          />
        </div>
      </>
    );
  },
);

// ============================================================================
// Guest view: reservations and gift pools.
// ============================================================================
const GuestView = component$<{ view: GuestListView; command: CommandAction }>(({ view, command }) => {
  const organizesShared = view.items.some(
    (i) => i.reservation?.role === "organizer" && (i.reservation.members?.length ?? 0) > 1,
  );
  return (
    <>
      <div>
        <h1 class="text-2xl font-bold">{view.list.title}</h1>
        <p class="opacity-70">{view.list.ownerName ? `${view.list.ownerName}'s list` : "Shared with you"}</p>
        <EventDate date={view.list.eventDate} />
        {view.list.description && (
          <p class="text-sm break-words whitespace-pre-line opacity-70">{view.list.description}</p>
        )}
      </div>

      {view.items.length === 0 ? (
        <div class="rounded-box bg-base-100 p-6 text-center shadow-sm">Nothing on this list yet.</div>
      ) : (
        <ul class="flex flex-col gap-3">
          {view.items.map((item) => (
            <GuestItemCard key={item.id} item={item} canReserve={view.canReserve} command={command} />
          ))}
        </ul>
      )}

      {view.finished.length > 0 && (
        <details class="collapse-arrow bg-base-100 collapse shadow-sm">
          <summary class="collapse-title font-medium">Finished gifts you were part of ({view.finished.length})</summary>
          <div class="collapse-content">
            <ul class="list">
              {view.finished.map((f) => (
                <li key={f.id} class="list-row">
                  <div>
                    <div class="font-medium">{f.name}</div>
                    <div class="text-sm opacity-70">
                      {f.members
                        .map((m) => `${m.name}: ${m.share === null ? "share not set" : `${m.share} %`}`)
                        .join(", ")}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}

      <div class="pt-2">
        <ConfirmAction
          command={command}
          cmd="leaveList"
          label="Leave this list"
          title="Leave this list?"
          text={
            organizesShared
              ? "Others joined a gift you organize. Hand it over first, then you can leave."
              : "You also leave every unfinished gift on it; a gift only you are in becomes free again. To come back you need a share link."
          }
          confirm={organizesShared ? undefined : "Leave list"}
        />
      </div>
    </>
  );
});

const GuestItemCard = component$<{ item: GuestItem; canReserve: boolean; command: CommandAction }>(
  ({ item, canReserve, command }) => {
    const r = item.reservation;
    return (
      <li class="card bg-base-100 shadow-sm">
        <div class="card-body gap-3">
          <div class="flex items-center gap-3">
            <WishIcon icon={item.icon} />
            <WishText item={item} class="min-w-0 flex-1" />
            {!r ? (
              canReserve ? (
                <Form action={command}>
                  <input type="hidden" name="cmd" value="reserve" />
                  <input type="hidden" name="itemId" value={item.id} />
                  <button class="btn btn-primary btn-sm">Reserve</button>
                </Form>
              ) : (
                <span class="badge badge-ghost">Available</span>
              )
            ) : (
              <span class="badge badge-neutral">Reserved</span>
            )}
          </div>

          {r && !r.role && (
            <div class="flex flex-wrap items-center gap-2">
              {r.hasApprovedRequest ? (
                <PoolButton
                  command={command}
                  cmd="joinPool"
                  poolId={r.poolId}
                  label="Your request was approved: join"
                  primary
                />
              ) : r.joinMode === "approval_required" && r.hasPendingRequest ? (
                <span class="badge badge-outline">Request sent, waiting for the organizer</span>
              ) : r.joinMode === "approval_required" && r.hasDeclinedRequest ? (
                <span class="badge badge-outline">The organizer declined your request</span>
              ) : (
                canReserve && (
                  <PoolButton
                    command={command}
                    cmd="joinPool"
                    poolId={r.poolId}
                    label={r.joinMode === "open" ? "Join this gift" : "Ask to join this gift"}
                  />
                )
              )}
            </div>
          )}

          {r?.role && r.members && (
            <div class="rounded-box bg-base-200 flex flex-col gap-3 p-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-sm font-medium">
                  {r.role === "organizer" ? "You are organizing this gift" : "You are part of this gift"}
                </span>
                <ConfirmAction
                  command={command}
                  cmd="leavePool"
                  fields={{ poolId: r.poolId }}
                  buttonClass="btn btn-sm"
                  label="Leave"
                  title={`Leave the gift for “${item.name}”?`}
                  text={
                    r.members.length === 1
                      ? "You are the only one in it, so the wish becomes free again."
                      : r.role === "organizer"
                        ? "Hand over organizing to someone else first, then you can leave."
                        : "Your share is given up. The others stay."
                  }
                  confirm={r.role === "organizer" && r.members.length > 1 ? undefined : "Leave gift"}
                />
              </div>

              <ul class="flex flex-col gap-2">
                {r.members.map((m) => (
                  <li key={m.userId} class="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>
                      {m.name} {m.isOrganizer && <span class="badge badge-sm">organizer</span>}
                    </span>
                    <span class="flex items-center gap-2">
                      {r.role === "organizer" ? (
                        <Form action={command} class="join">
                          <input type="hidden" name="cmd" value="share" />
                          <input type="hidden" name="poolId" value={r.poolId} />
                          <input type="hidden" name="userId" value={m.userId} />
                          <input
                            class="input input-sm join-item w-20"
                            type="text"
                            name="percent"
                            inputMode="decimal"
                            required
                            pattern="\s*(100([.,]0{1,2})?|\d{1,2}([.,]\d{1,2})?)\s*"
                            title="A number up to 100, for example 33.5"
                            value={m.share === null ? "" : String(m.share)}
                            placeholder="%"
                            aria-label={`Share of ${m.name} in percent`}
                          />
                          <button class="btn btn-sm join-item">Set</button>
                        </Form>
                      ) : (
                        <span>{m.share === null ? "share not set yet" : `${m.share} %`}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>

              {r.role === "organizer" && (
                <div class="border-base-300 flex flex-col gap-2 border-t pt-3">
                  <div class="flex flex-wrap items-center gap-2 text-sm">
                    <span>Shares: {r.splitMode === "auto" ? "split equally" : "set by hand"}</span>
                    {r.splitMode === "manual" && (
                      <PoolMode
                        command={command}
                        cmd="splitMode"
                        poolId={r.poolId}
                        mode="auto"
                        label="Split equally again"
                      />
                    )}
                  </div>
                  <div class="flex flex-wrap items-center gap-2 text-sm">
                    <span>
                      Joining: {r.joinMode === "open" ? "open to everyone on the list" : "needs your approval"}
                    </span>
                    <PoolMode
                      command={command}
                      cmd="joinMode"
                      poolId={r.poolId}
                      mode={r.joinMode === "open" ? "approval_required" : "open"}
                      label={r.joinMode === "open" ? "Require approval" : "Open it up"}
                    />
                  </div>
                  {r.requests.map((req) => (
                    <div key={req.id} class="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span>{req.name} wants to join</span>
                      <span class="flex gap-2">
                        {(["approve", "decline"] as const).map((decision) => (
                          <Form key={decision} action={command}>
                            <input type="hidden" name="cmd" value="decide" />
                            <input type="hidden" name="requestId" value={req.id} />
                            <input type="hidden" name="decision" value={decision} />
                            <button class={decision === "approve" ? "btn btn-sm" : "btn btn-ghost btn-sm"}>
                              {decision === "approve" ? "Approve" : "Decline"}
                            </button>
                          </Form>
                        ))}
                      </span>
                    </div>
                  ))}
                  {r.members.length > 1 && (
                    <Form action={command} class="join">
                      <input type="hidden" name="cmd" value="transfer" />
                      <input type="hidden" name="poolId" value={r.poolId} />
                      <select class="select select-sm join-item" name="userId" aria-label="New organizer">
                        {r.members
                          .filter((m) => !m.isOrganizer)
                          .map((m) => (
                            <option key={m.userId} value={m.userId}>
                              {m.name}
                            </option>
                          ))}
                      </select>
                      <button class="btn btn-sm join-item">Hand over organizing</button>
                    </Form>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </li>
    );
  },
);

const PoolButton = component$<{
  command: CommandAction;
  cmd: string;
  poolId: string;
  label: string;
  primary?: boolean;
}>(({ command, cmd, poolId, label, primary }) => (
  <Form action={command}>
    <input type="hidden" name="cmd" value={cmd} />
    <input type="hidden" name="poolId" value={poolId} />
    <button class={primary ? "btn btn-primary btn-sm" : "btn btn-sm"}>{label}</button>
  </Form>
));

const PoolMode = component$<{ command: CommandAction; cmd: string; poolId: string; mode: string; label: string }>(
  ({ command, cmd, poolId, mode, label }) => (
    <Form action={command}>
      <input type="hidden" name="cmd" value={cmd} />
      <input type="hidden" name="poolId" value={poolId} />
      <input type="hidden" name="mode" value={mode} />
      <button class="btn btn-ghost btn-xs">{label}</button>
    </Form>
  ),
);

export const head: DocumentHead = { title: "List · Mochi" };
