import { component$ } from "@qwik.dev/core";
import { Form } from "@qwik.dev/router";
import { ConfirmAction } from "~/components/confirm-action";
import type { GuestItem, PoolMember } from "~/lib/services/wishlist";
import type { CommandAction } from "~/routes/lists/[id]";

/** "33.33% · €166.31"; the amount only when the wish has a price. */
export const splitLabel = (m: PoolMember) => {
  if (m.share === null) return "share not set";
  return m.amount === null ? `${m.share}%` : `${m.share}% · €${m.amount}`;
};

/** What leaving the gift does, asked before it happens. */
const leaveText = (role: "organizer" | "member", members: number) => {
  if (members === 1) return "You are the only one in it, so the wish becomes free again.";
  return role === "organizer"
    ? "Hand over organizing to someone else first, then you can leave."
    : "Your share is given up. The others stay.";
};

/** A gift the viewer is part of: who is in, what each gives, and what an organizer decides. */
export const PoolPanel = component$<{ item: GuestItem; command: CommandAction }>(({ item, command }) => {
  const r = item.reservation;
  if (!r?.role || !r.members) return null;
  return (
    <div class="rounded-box bg-base-200 flex flex-col gap-3 p-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="font-bold">
          {r.role === "organizer" ? "You are organizing this gift" : "You are part of this gift"}
        </span>
        <ConfirmAction
          command={command}
          cmd="leavePool"
          fields={{ poolId: r.poolId }}
          label="Leave"
          title={`Leave the gift for “${item.name}”?`}
          text={leaveText(r.role, r.members.length)}
          confirm={r.role === "organizer" && r.members.length > 1 ? undefined : "Leave gift"}
        />
      </div>

      <ul class="flex flex-col gap-2">
        {r.members.map((m) => (
          <li key={m.userId} class="flex items-center gap-3">
            <span
              aria-hidden="true"
              class="bg-info text-info-content grid size-9 shrink-0 place-items-center rounded-full font-bold"
            >
              {Array.from(m.name)[0]?.toUpperCase()}
            </span>
            {/* the share is under the name: beside it, it dropped to its own line on a phone */}
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-x-2">
                <span class="min-w-0 wrap-anywhere">{m.name}</span>
                {m.isOrganizer && <span class="badge badge-soft badge-primary">organizer</span>}
              </div>
              <div class="text-neutral text-sm">{splitLabel(m)}</div>
            </div>
          </li>
        ))}
      </ul>

      {r.role === "organizer" && (
        <div class="border-base-300 flex flex-col gap-2 border-t pt-3">
          <span>Shares are split equally.</span>
          <div class="flex flex-wrap items-center gap-2">
            <span>Joining: {r.joinMode === "open" ? "open to everyone on the list" : "needs your approval"}</span>
            <Form action={command}>
              <input type="hidden" name="cmd" value="joinMode" />
              <input type="hidden" name="poolId" value={r.poolId} />
              <input type="hidden" name="mode" value={r.joinMode === "open" ? "approval_required" : "open"} />
              <button class="btn btn-soft btn-primary">
                {r.joinMode === "open" ? "Require approval" : "Open it up"}
              </button>
            </Form>
          </div>
          {r.requests.map((req) => (
            <div key={req.id} class="flex flex-wrap items-center justify-between gap-2">
              <span class="min-w-0 wrap-anywhere">{req.name} wants to join</span>
              <span class="flex gap-2">
                {(["approve", "decline"] as const).map((decision) => (
                  <Form key={decision} action={command}>
                    <input type="hidden" name="cmd" value="decide" />
                    <input type="hidden" name="requestId" value={req.id} />
                    <input type="hidden" name="decision" value={decision} />
                    <button class={decision === "approve" ? "btn btn-soft btn-primary" : "btn btn-ghost"}>
                      {decision === "approve" ? "Approve" : "Decline"}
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
                  <span class="label">New organizer</span>
                  <select name="userId" aria-label="New organizer">
                    {r.members
                      .filter((m) => !m.isOrganizer)
                      .map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                </label>
                <button class="btn btn-soft btn-primary">Hand over organizing</button>
              </div>
            </Form>
          )}
        </div>
      )}
    </div>
  );
});
