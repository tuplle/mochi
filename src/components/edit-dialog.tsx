import { component$, Slot } from "@qwik.dev/core";
import { Form, type ActionStore } from "@qwik.dev/router";

/**
 * A button that opens a form in a native popover. The fields are the children;
 * each carries its saved value in `data-saved`, put back on every open, so that
 * nothing typed and then cancelled stays there looking saved.
 */
export const EditDialog = component$<{
  command: ActionStore<any, any, boolean>;
  cmd: string;
  fields?: Record<string, string>;
  label: string;
  title: string;
  buttonClass?: string;
  ariaLabel?: string;
}>(({ command, cmd, fields, label, title, buttonClass, ariaLabel }) => {
  const id = [cmd, ...Object.values(fields ?? {})].join("-");
  return (
    <>
      <div
        id={id}
        popover="auto"
        class="modal"
        role="dialog"
        aria-label={title}
        onToggle$={(event, el) => {
          if (event.newState !== "open") return;
          for (const field of el.querySelectorAll<HTMLInputElement>("[data-saved]")) {
            // a radio group marks only its saved choice
            if (field.type === "radio") field.checked = true;
            else field.value = field.dataset.saved!;
          }
        }}
      >
        <div class="modal-box whitespace-normal">
          <h3 class="pb-3 text-lg font-bold">{title}</h3>
          <Form
            action={command}
            class="grid gap-3 sm:grid-cols-2"
            onSubmitCompleted$={() => document.getElementById(id)?.hidePopover()}
          >
            <input type="hidden" name="cmd" value={cmd} />
            {Object.entries(fields ?? {}).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <Slot />
            <div class="modal-action sm:col-span-2">
              <button type="button" class="btn" popovertarget={id} popovertargetaction="hide">
                Cancel
              </button>
              <button class="btn btn-primary">Save</button>
            </div>
          </Form>
        </div>
      </div>
      <button type="button" class={buttonClass ?? "btn btn-ghost btn-sm"} popovertarget={id} aria-label={ariaLabel}>
        {label}
      </button>
    </>
  );
});
