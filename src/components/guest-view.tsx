import { component$ } from "@qwik.dev/core";
import { Form, Link } from "@qwik.dev/router";
import { ArrowLeft, Clock, X } from "lucide-static";
import { ConfirmAction } from "~/components/confirm-action";
import { EmptyState } from "~/components/empty-state";
import { EventDate } from "~/components/event-date";
import { Icon } from "~/components/icon";
import { PoolPanel, splitLabel } from "~/components/pool-panel";
import { WishIcon } from "~/components/wish-icon";
import { WishText } from "~/components/wish-text";
import { personName } from "~/lib/i18n/format";
import type { GuestItem, GuestListView } from "~/lib/services/wishlist";
import type { CommandAction } from "~/routes/lists/[id]";
import { m } from "~/lib/i18n/m";

/** Guest view: reservations and gift pools. */
export const GuestView = component$<{ view: GuestListView; command: CommandAction }>(({ view, command }) => {
  const organizesShared = view.items.some(
    (i) => i.reservation?.role === "organizer" && (i.reservation.members?.length ?? 0) > 1,
  );
  return (
    <>
      <header class="flex flex-col gap-2">
        <Link href="/shared/" class="btn btn-ghost -ml-2 w-fit px-2">
          <Icon svg={ArrowLeft} />
          {m.nav_shared()}
        </Link>
        <div class="wrap-anywhere">
          <h1 class="text-2xl font-bold">{view.list.title}</h1>
          <p class="text-neutral">
            {view.list.ownerName ? m.list_owner({ name: personName(view.list.ownerName) }) : m.guest_shared_with_you()}
          </p>
          <EventDate date={view.list.eventDate} />
          {view.list.description && <p class="text-neutral whitespace-pre-line">{view.list.description}</p>}
          <p class="text-neutral pt-2 text-sm">
            {view.list.ownerName
              ? m.guest_never_sees({ name: personName(view.list.ownerName) })
              : m.guest_never_sees_owner()}
          </p>
        </div>
      </header>

      {view.items.length === 0 ? (
        <EmptyState pose="sleepy" title={m.guest_empty()} />
      ) : (
        <ul class="flex flex-col gap-3">
          {view.items.map((item) => (
            <GuestItemCard key={item.id} item={item} canReserve={view.canReserve} command={command} />
          ))}
        </ul>
      )}

      {view.finished.length > 0 && (
        <details class="collapse-arrow bg-base-100 shadow-bloom collapse">
          <summary class="collapse-title font-bold">{m.guest_finished({ count: view.finished.length })}</summary>
          <div class="collapse-content">
            <ul class="list">
              {view.finished.map((f) => (
                <li key={f.id} class="list-row px-0">
                  <div class="min-w-0 wrap-anywhere">
                    <div class="font-bold">{f.name}</div>
                    <ul class="text-neutral">
                      {f.members.map((member) => (
                        <li key={member.userId}>{`${personName(member.name)}: ${splitLabel(member)}`}</li>
                      ))}
                    </ul>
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
          buttonClass="btn btn-ghost text-error -ml-4"
          label={m.guest_leave()}
          title={m.guest_leave_ask()}
          text={organizesShared ? m.guest_leave_organizer() : m.guest_leave_text()}
          confirm={organizesShared ? undefined : m.guest_leave_confirm()}
        />
      </div>
    </>
  );
});

const GuestItemCard = component$<{ item: GuestItem; canReserve: boolean; command: CommandAction }>(
  ({ item, canReserve, command }) => {
    const r = item.reservation;
    return (
      <li class="card bg-base-100 shadow-bloom">
        <div class="card-body gap-3 p-4">
          <div class="flex items-start gap-3">
            <WishIcon icon={item.icon} />
            <WishText item={item} class="min-w-0 flex-1" />
            <ReserveState item={item} canReserve={canReserve} command={command} />
          </div>

          {r && !r.role && <JoinState reservation={r} canReserve={canReserve} command={command} />}

          <PoolPanel item={item} command={command} />
        </div>
      </li>
    );
  },
);

/** Beside the wish: reserve it, or whether somebody has. */
const ReserveState = component$<{ item: GuestItem; canReserve: boolean; command: CommandAction }>(
  ({ item, canReserve, command }) => {
    if (item.reservation) return <span class="badge badge-neutral">{m.wish_reserved()}</span>;
    if (!canReserve) return <span class="badge badge-ghost">{m.guest_available()}</span>;
    return (
      <Form action={command}>
        <input type="hidden" name="cmd" value="reserve" />
        <input type="hidden" name="itemId" value={item.id} />
        <button class="btn btn-primary">{m.guest_reserve()}</button>
      </Form>
    );
  },
);

/** For a guest outside the pool: join it, or what became of the request. */
const JoinState = component$<{
  reservation: NonNullable<GuestItem["reservation"]>;
  canReserve: boolean;
  command: CommandAction;
}>(({ reservation: r, canReserve, command }) => {
  const asks = r.joinMode === "approval_required";
  let content = null;
  if (r.hasApprovedRequest) {
    content = <PoolButton command={command} poolId={r.poolId} label={m.guest_approved_join()} primary />;
  } else if (asks && r.hasPendingRequest) {
    // plain text with an icon: an outlined pill looked like a button
    content = (
      <p class="text-neutral flex items-center gap-2">
        <Icon svg={Clock} />
        {m.guest_request_sent()}
      </p>
    );
  } else if (asks && r.hasDeclinedRequest) {
    content = (
      <p class="text-neutral flex items-center gap-2">
        <Icon svg={X} />
        {m.guest_declined()}
      </p>
    );
  } else if (canReserve) {
    content = <PoolButton command={command} poolId={r.poolId} label={asks ? m.guest_ask_join() : m.guest_join()} />;
  }
  return <div class="flex flex-wrap items-center gap-2">{content}</div>;
});

const PoolButton = component$<{ command: CommandAction; poolId: string; label: string; primary?: boolean }>(
  ({ command, poolId, label, primary }) => (
    <Form action={command}>
      <input type="hidden" name="cmd" value="joinPool" />
      <input type="hidden" name="poolId" value={poolId} />
      <button class={primary ? "btn btn-primary" : "btn btn-soft btn-primary"}>{label}</button>
    </Form>
  ),
);
