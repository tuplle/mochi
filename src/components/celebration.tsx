import { component$ } from "@qwik.dev/core";
import { Mascot } from "./mascot";
import { personName } from "~/lib/i18n/format";
import type { CommandResult } from "~/lib/commands";
import { m } from "~/lib/i18n/m";

/**
 * Who gave the gift that was just marked as received. Without JavaScript it is
 * an open dialog; with it a modal one (focus stays inside, Escape closes).
 */
export const Celebration = component$<{ command: { isRunning: boolean; value?: CommandResult } }>(({ command }) => {
  const result = command.value;
  const gift = result?.ok ? result.received : undefined;
  if (command.isRunning || !gift?.contributors.length) return null;
  return (
    <dialog
      key={gift.itemId}
      open
      class="modal modal-bottom sm:modal-middle"
      aria-labelledby="celebration-title"
      aria-describedby="celebration-names"
      onQVisible$={(_, el) => {
        // closed by hand before the script arrived: do not bring it back
        if (!el.open) return;
        el.close();
        el.showModal();
      }}
    >
      <div class="modal-box text-center">
        <Mascot pose="celebrating" class="mx-auto w-32" />
        <h2 id="celebration-title" class="text-xl font-bold">
          {m.celebration_title()}
        </h2>
        <div id="celebration-names">
          <p class="py-2 break-words">{gift.name}</p>
          <p class="text-neutral text-sm">{m.celebration_by()}</p>
          <ul class="py-1 font-medium break-words">
            {gift.contributors.map((name, i) => (
              <li key={i}>{personName(name)}</li>
            ))}
          </ul>
        </div>
        <p class="text-neutral pt-2 text-sm">{m.celebration_private()}</p>
        <form method="dialog" class="modal-action justify-center">
          <button type="submit" class="btn btn-primary" autofocus>
            {m.celebration_back()}
          </button>
        </form>
      </div>
    </dialog>
  );
});
