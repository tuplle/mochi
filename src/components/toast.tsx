import { component$ } from "@qwik.dev/core";
import type { CommandResult } from "~/lib/commands";

/** The outcome of the last command. Gone while the next one runs, so it shows (and fades) again. */
export const Toast = component$<{ command: { isRunning: boolean; value?: CommandResult } }>(({ command }) => {
  const result = command.value;
  if (command.isRunning || !result?.message) return null;
  return (
    <div class="toast toast-center pointer-events-none z-10 w-full max-w-md">
      {result.ok ? (
        <div role="status" class="alert alert-success animate-toast">
          <span>{result.message}</span>
        </div>
      ) : (
        <div role="alert" class="alert alert-error pointer-events-auto">
          <span class="whitespace-normal">{result.message}</span>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            aria-label="Close"
            onClick$={(_, el) => (el.parentElement!.hidden = true)}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
});
