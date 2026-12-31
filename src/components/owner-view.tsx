import { component$ } from "@qwik.dev/core";
import { Form, Link } from "@qwik.dev/router";
import { ArrowLeft } from "lucide-static";
import { ConfirmAction } from "~/components/confirm-action";
import { CopyLink } from "~/components/copy-link";
import { EditDialog } from "~/components/edit-dialog";
import { EmptyState } from "~/components/empty-state";
import { EventDate, EventDateField } from "~/components/event-date";
import { Icon } from "~/components/icon";
import { Mascot } from "~/components/mascot";
import { QrCode } from "~/components/qr-code";
import { WishFields } from "~/components/wish-fields";
import { WishIcon } from "~/components/wish-icon";
import { WishText } from "~/components/wish-text";
import { formatDay } from "~/lib/format-day";
import type { OwnerListView } from "~/lib/services/wishlist";
import type { CommandAction } from "~/routes/lists/[id]";

/**
 * Owner view: wishes, sharing, received gifts. There is deliberately nothing about
 * reservations in here (and nothing to show: the data is not loaded).
 */
export const OwnerView = component$<{ view: OwnerListView; command: CommandAction; origin: string }>(
  ({ view, command, origin }) => {
    const hasLink = view.links.some((l) => l.status === "pending");
    const shared = hasLink || view.invitations.length > 0;
    return (
      <>
        <header class="flex flex-col gap-2">
          <Link href="/" class="btn btn-ghost -ml-2 w-fit px-2">
            <Icon svg={ArrowLeft} />
            My lists
          </Link>
          <div class="wrap-anywhere">
            <h1 class="text-2xl font-bold">{view.list.title}</h1>
            <div class="flex flex-wrap items-center gap-x-2">
              <EventDate date={view.list.eventDate} />
              {view.items.length > 0 && view.list.eventDate && (
                <span aria-hidden="true" class="text-neutral">
                  ·
                </span>
              )}
              {view.items.length > 0 && (
                <p class="text-neutral text-sm">{view.items.length === 1 ? "1 wish" : `${view.items.length} wishes`}</p>
              )}
            </div>
            {view.list.description && <p class="text-neutral whitespace-pre-line">{view.list.description}</p>}
          </div>
          <div class="flex flex-wrap gap-2 pt-1">
            <EditDialog
              command={command}
              cmd="addItem"
              label="Add a wish"
              title="Add a wish"
              buttonClass={view.items.length === 0 ? "btn btn-soft btn-primary" : "btn btn-primary"}
              submitLabel="Add to list"
              keepOpenOnError
              resetOnSuccess
            >
              <WishFields />
            </EditDialog>
            <a href="#share" class="btn btn-soft btn-primary">
              Share
            </a>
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
        </header>

        {/* always the same: nothing here may depend on what guests do */}
        <div class="rounded-box bg-secondary text-secondary-content flex items-center gap-3 px-4 py-2">
          <Mascot pose="shy" class="w-12" />
          <p>
            <strong>No peeking!</strong> Who chips in stays a secret until you mark a wish as received.
          </p>
        </div>

        {view.items.length === 0 ? (
          <EmptyState pose="sleepy" title="Your list is empty">
            <button type="button" class="btn btn-primary" popovertarget="addItem">
              Add your first wish
            </button>
          </EmptyState>
        ) : (
          <ul class="flex flex-col gap-3">
            {view.items.map((item) => (
              <li key={item.id} class="card bg-base-100 shadow-bloom">
                <div class="card-body gap-3 p-4">
                  <div class="flex gap-3">
                    <WishIcon icon={item.icon} />
                    <WishText item={item} class="min-w-0 flex-1" />
                  </div>
                  <div class="flex flex-wrap justify-end gap-1">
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
                      buttonClass="btn btn-ghost"
                      confirmClass="btn btn-primary"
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
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* After the first items the owner is nudged to share. */}
        <section
          id="share"
          class={[
            "card bg-base-100 shadow-bloom scroll-mt-4",
            view.items.length >= 1 && !shared && "ring-primary ring-2",
          ]}
        >
          <div class="card-body gap-3">
            <h2 class="card-title">Share this list</h2>
            <p class="text-neutral">
              Anyone with the link can look at the list. They sign in only when they want to reserve something. You will
              not see what they reserve.
            </p>
            {view.links
              .filter((l) => l.status === "pending")
              .map((l) => (
                <div key={l.id} class="flex flex-col gap-2">
                  <CopyLink url={`${origin}/join/${l.token}`} />
                  <div class="flex flex-wrap gap-2">
                    <QrCode id={`qr-${l.id}`} url={`${origin}/join/${l.token}`} />
                    <ConfirmAction
                      command={command}
                      cmd="revokeLink"
                      fields={{ linkId: l.id }}
                      label="Revoke"
                      title="Revoke this link?"
                      text="Nobody new can join with it. People who already joined keep the list."
                      confirm="Revoke link"
                    />
                  </div>
                </div>
              ))}
            <Form action={command}>
              <input type="hidden" name="cmd" value="createLink" />
              <button class={hasLink ? "btn btn-ghost -ml-4" : "btn btn-soft btn-primary"}>
                {hasLink ? "Create another link" : "Create a share link"}
              </button>
            </Form>

            <div class="divider my-0">or</div>
            <p class="text-neutral">Send an invitation that only the person with that e-mail address can accept.</p>
            <Form action={command} spaReset>
              <input type="hidden" name="cmd" value="invite" />
              {/* the hidden field stays outside: as the first child it would take the rounded end of the `join` */}
              <div class="join w-full">
                <input
                  class="input join-item w-full"
                  type="email"
                  name="email"
                  required
                  maxLength={254}
                  placeholder="anna@example.com"
                  aria-label="E-mail address to invite"
                />
                <button class="btn btn-soft btn-primary join-item">Invite</button>
              </div>
            </Form>
            {view.invitations.length > 0 && (
              <ul class="divide-base-300 divide-y">
                {view.invitations.map((i) => (
                  <li key={i.id} class="flex items-center justify-between gap-2 py-1">
                    <div class="min-w-0">
                      <div class="break-all">{i.email}</div>
                      <div class="text-neutral text-sm">Not accepted yet</div>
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
          <section class="card bg-base-100 shadow-bloom">
            <div class="card-body gap-3">
              <h2 class="card-title">People on this list</h2>
              <ul class="divide-base-300 divide-y">
                {view.people.map((person) => (
                  <li key={person.userId} class="flex items-center justify-between gap-2 py-1">
                    <div class="min-w-0 wrap-anywhere">{person.name}</div>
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
          <details class="collapse-arrow bg-base-100 shadow-bloom collapse">
            <summary class="collapse-title font-bold">Received gifts ({view.received.length})</summary>
            <div class="collapse-content">
              <ul class="list">
                {view.received.map((r) => (
                  <li key={r.id} class="list-row px-0">
                    <WishIcon icon={r.icon} />
                    <div class="min-w-0 wrap-anywhere">
                      <div class="font-bold">{r.name}</div>
                      {r.clearedAt && <div class="text-neutral text-sm">{formatDay(r.clearedAt.slice(0, 10))}</div>}
                      {r.contributors.length > 0 && <div class="text-neutral">From {r.contributors.join(", ")}</div>}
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
            buttonClass="btn btn-ghost text-error -ml-4"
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
