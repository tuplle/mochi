import { component$ } from "@qwik.dev/core";
import { X } from "lucide-static";
import { Icon } from "./icon";
import type { CommandResult } from "~/lib/commands";
import { m } from "~/lib/i18n/m";

/** The outcome of the last command. Gone while the next one runs, so it shows (and fades) again. */
export const Toast = component$<{ command: { isRunning: boolean; value?: CommandResult } }>(({ command }) => {
  const result = command.value;
  if (command.isRunning || !result?.message) return null;
  return (
    <div class="toast toast-center pointer-events-none z-10 w-full max-w-md max-md:mb-[calc(4rem+env(safe-area-inset-bottom))]">
      {result.ok ? (
        <output class="alert alert-success animate-toast">
          <span>{result.message}</span>
        </output>
      ) : (
        <div role="alert" class="alert alert-error pointer-events-auto">
          <span class="whitespace-normal">{result.message}</span>
          <button
            type="button"
            class="btn btn-ghost btn-circle"
            aria-label={m.common_close()}
            onClick$={(_, el) => (el.parentElement!.hidden = true)}
          >
            <Icon svg={X} />
          </button>
        </div>
      )}
    </div>
  );
});
