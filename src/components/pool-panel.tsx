import { component$ } from "@qwik.dev/core";
import { Form } from "@qwik.dev/router";
import { ConfirmAction } from "~/components/confirm-action";
import { formatPercent, formatPrice, personName } from "~/lib/i18n/format";
import type { GuestItem, PoolMember } from "~/lib/services/wishlist";
import type { CommandAction } from "~/routes/lists/[id]";
import { m } from "~/lib/i18n/m";

/** "33.33% · €166.31"; the amount only when the wish has a price. */
export const splitLabel = ({ share, amount }: PoolMember) => {
  if (share === null) return m.pool_share_unset();
  return amount === null ? formatPercent(share) : `${formatPercent(share)} · ${formatPrice(amount)}`;
};

/** What leaving the gift does, asked before it happens. */
const leaveText = (role: "organizer" | "member", members: number) => {
  if (members === 1) return m.pool_leave_alone();
  return role === "organizer" ? m.pool_leave_organizer() : m.pool_leave_member();
};

/** A gift the viewer is part of: who is in, what each gives, and what an organizer decides. */
export const PoolPanel = component$<{ item: GuestItem; command: CommandAction }>(({ item, command }) => {
  const r = item.reservation;
  if (!r?.role || !r.members) return null;
  return (
    <div class="rounded-box bg-base-200 flex flex-col gap-3 p-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="font-bold">{r.role === "organizer" ? m.pool_organizing() : m.pool_member()}</span>
        <ConfirmAction
          command={command}
          cmd="leavePool"
          fields={{ poolId: r.poolId }}
          label={m.pool_leave()}
          title={m.pool_leave_ask({ name: item.name })}
          text={leaveText(r.role, r.members.length)}
          confirm={r.role === "organizer" && r.members.length > 1 ? undefined : m.pool_leave_confirm()}
        />
      </div>

      <ul class="flex flex-col gap-2">
        {r.members.map((member) => (
          <li key={member.userId} class="flex items-center gap-3">
            <span
              aria-hidden="true"
              class="bg-info text-info-content grid size-9 shrink-0 place-items-center rounded-full font-bold"
            >
              {Array.from(personName(member.name))[0]?.toUpperCase()}
            </span>
            {/* the share is under the name: beside it, it dropped to its own line on a phone */}
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-x-2">
                <span class="min-w-0 wrap-anywhere">{personName(member.name)}</span>
                {member.isOrganizer && <span class="badge badge-soft badge-primary">{m.pool_organizer()}</span>}
              </div>
              <div class="text-neutral text-sm">{splitLabel(member)}</div>
            </div>
          </li>
        ))}
      </ul>

      {r.role === "organizer" && (
        <div class="border-base-300 flex flex-col gap-2 border-t pt-3">
          <span>{m.pool_equal()}</span>
          <div class="flex flex-wrap items-center gap-2">
            <span>{r.joinMode === "open" ? m.pool_joining_open() : m.pool_joining_approval()}</span>
            <Form action={command}>
              <input type="hidden" name="cmd" value="joinMode" />
              <input type="hidden" name="poolId" value={r.poolId} />
              <input type="hidden" name="mode" value={r.joinMode === "open" ? "approval_required" : "open"} />
              <button class="btn btn-soft btn-primary">
                {r.joinMode === "open" ? m.pool_require() : m.pool_open()}
              </button>
            </Form>
          </div>
          {r.requests.map((req) => (
            <div key={req.id} class="flex flex-wrap items-center justify-between gap-2">
              <span class="min-w-0 wrap-anywhere">{m.pool_wants({ name: personName(req.name) })}</span>
              <span class="flex gap-2">
                {(["approve", "decline"] as const).map((decision) => (
                  <Form key={decision} action={command}>
                    <input type="hidden" name="cmd" value="decide" />
                    <input type="hidden" name="requestId" value={req.id} />
                    <input type="hidden" name="decision" value={decision} />
                    <button class={decision === "approve" ? "btn btn-soft btn-primary" : "btn btn-ghost"}>
                      {decision === "approve" ? m.pool_approve() : m.pool_decline()}
                    </button>
                  </Form>
                ))}
              </span>
            </div>
          ))}
          {r.members.length > 1 && (
            <Form action={command}>
              <input type="hidden" name="cmd" value="transfer" />
              <input type="hidden" name="poolId" value={r.poolId} />
              {/* not a `join`: on a phone it squeezed the name out of the select */}
              <div class="flex flex-wrap gap-2">
                {/* wide enough for the label and a name; else the button wraps under it */}
                <label class="select min-w-[min(18rem,100%)] flex-1">
                  <span class="label">{m.pool_new_organizer()}</span>
                  <select name="userId" aria-label={m.pool_new_organizer()}>
                    {r.members
                      .filter((member) => !member.isOrganizer)
                      .map((member) => (
                        <option key={member.userId} value={member.userId}>
                          {personName(member.name)}
                        </option>
                      ))}
                  </select>
                </label>
                <button class="btn btn-soft btn-primary">{m.pool_hand_over()}</button>
              </div>
            </Form>
          )}
        </div>
      )}
    </div>
  );
});
