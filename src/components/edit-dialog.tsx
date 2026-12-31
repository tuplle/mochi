import { $, component$, Slot, sync$, useSignal } from "@qwik.dev/core";
import { Form, type ActionStore } from "@qwik.dev/router";
import type { CommandResult } from "~/lib/commands";
import { m } from "~/lib/i18n/m";

/**
 * A button that opens a form in a native popover. The fields are the children;
 * each carries its saved value in `data-saved`, put back on every open, so that
 * nothing typed and then cancelled stays there looking saved.
 *
 * With `keepOpenOnError` a refusal is shown in the dialog, which stays open with
 * everything typed. With `resetOnSuccess` the form is empty again afterwards
 * (fields with `data-default` are the radios to check again).
 */
export const EditDialog = component$<{
  command: ActionStore<any, any, boolean>;
  cmd: string;
  fields?: Record<string, string>;
  label: string;
  title: string;
  buttonClass?: string;
  ariaLabel?: string;
  submitLabel?: string;
  keepOpenOnError?: boolean;
  resetOnSuccess?: boolean;
}>((props) => {
  const { command, cmd, fields, label, title, buttonClass, ariaLabel, keepOpenOnError, resetOnSuccess } = props;
  const id = [cmd, ...Object.values(fields ?? {})].join("-");
  // its own copy: `command` is shared by every form of the page
  const error = useSignal("");
  return (
    <>
      <dialog
        id={id}
        popover="auto"
        class="modal modal-bottom sm:modal-middle outline-none"
        aria-label={title}
        // a `<dialog>` would otherwise focus its first field, which raises the keyboard of a phone
        autofocus
        onToggle$={[
          // `sync$`: it has to run with the click. A handler that is still being downloaded would run
          // over what has been typed in the meantime
          sync$((event: ToggleEvent, el: HTMLElement) => {
            if (event.newState !== "open") return;
            // what was unfolded the last time is folded again
            for (const box of el.querySelectorAll<HTMLInputElement>("[data-collapse]")) box.checked = false;
            for (const field of el.querySelectorAll<HTMLInputElement>("[data-saved]")) {
              // a radio group marks only its saved choice
              if (field.type === "radio") field.checked = true;
              else field.value = field.dataset.saved!;
            }
            // a radio group of a new record has no choice until now
            for (const radio of el.querySelectorAll<HTMLInputElement>("[data-default]")) {
              if (!el.querySelector(`input[name="${radio.name}"]:checked`)) radio.checked = true;
            }
          }),
          $((event: ToggleEvent) => {
            if (event.newState === "open") error.value = "";
          }),
        ]}
      >
        <div class="modal-box whitespace-normal">
          <h3 class="pb-3 text-lg font-bold">{title}</h3>
          <Form
            action={command}
            class="grid gap-3 sm:grid-cols-2"
            onSubmitCompleted$={(event, form) => {
              const result = event.detail.value as CommandResult | undefined;
              if (result && !result.ok && keepOpenOnError) {
                error.value = result.message;
                // the disabled button let go of the focus: give it back to the form
                form.querySelector<HTMLElement>("input:not([type=hidden])")?.focus();
                return;
              }
              error.value = "";
              if (result?.ok && resetOnSuccess) {
                form.reset();
                // reset() leaves radios drawn in the browser unchecked: Qwik sets `checked`, not the default
                for (const radio of form.querySelectorAll<HTMLInputElement>("[data-default]")) radio.checked = true;
              }
              const dialog = document.getElementById(id);
              dialog?.hidePopover();
              // and to the button that opened the dialog, which follows it
              (dialog?.nextElementSibling as HTMLElement | null)?.focus();
            }}
          >
            <input type="hidden" name="cmd" value={cmd} />
            {Object.entries(fields ?? {}).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <Slot />
            {error.value && (
              <div role="alert" class="alert alert-error sm:col-span-2">
                <span>{error.value}</span>
              </div>
            )}
            <div class="modal-action sm:col-span-2">
              <button type="button" class="btn btn-ghost" popovertarget={id} popovertargetaction="hide">
                {m.common_cancel()}
              </button>
              <button class="btn btn-primary" disabled={command.isRunning}>
                {command.isRunning && <span class="loading loading-spinner" />}
                {props.submitLabel ?? m.common_save()}
              </button>
            </div>
          </Form>
        </div>
      </dialog>
      <button type="button" class={buttonClass ?? "btn btn-ghost"} popovertarget={id} aria-label={ariaLabel}>
        {label}
      </button>
    </>
  );
});
