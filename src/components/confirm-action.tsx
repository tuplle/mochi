import { component$ } from "@qwik.dev/core";
import { Form, type ActionStore } from "@qwik.dev/router";
import { m } from "~/lib/i18n/m";

/**
 * A button that asks first. The dialog is a native popover, so it opens and
 * cancels without JavaScript; it closes after the command so the toast shows.
 */
export const ConfirmAction = component$<{
  command: ActionStore<any, any, boolean>;
  cmd: string;
  fields?: Record<string, string>;
  label: string;
  title: string;
  text: string;
  /** Left out when the action is not possible: the dialog then only explains why. */
  confirm?: string;
  /** Red text unless given: most of what asks first takes something away. */
  buttonClass?: string;
  /** The confirming button, red unless given. */
  confirmClass?: string;
  ariaLabel?: string;
  /** Submit as a full page load, for actions that end the session. */
  reloadDocument?: boolean;
}>(({ command, cmd, fields, label, title, text, confirm, buttonClass, confirmClass, ariaLabel, reloadDocument }) => {
  const id = [cmd, ...Object.values(fields ?? {})].join("-");
  return (
    <>
      <dialog id={id} popover="auto" class="modal modal-bottom sm:modal-middle" aria-label={title}>
        <div class="modal-box whitespace-normal">
          <h3 class="text-lg font-bold">{title}</h3>
          <p class="text-neutral py-2">{text}</p>
          <Form
            action={command}
            reloadDocument={reloadDocument}
            class="modal-action"
            onSubmitCompleted$={() => {
              const dialog = document.getElementById(id);
              dialog?.hidePopover();
              // the disabled button let go of the focus: back to the button after the dialog, if it is still there
              (dialog?.nextElementSibling as HTMLElement | null)?.focus();
            }}
          >
            <input type="hidden" name="cmd" value={cmd} />
            {Object.entries(fields ?? {}).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <button type="button" class="btn btn-ghost" popovertarget={id} popovertargetaction="hide" autofocus>
              {confirm ? m.common_cancel() : m.common_close()}
            </button>
            {confirm && (
              <button class={confirmClass ?? "btn btn-error"} disabled={command.isRunning}>
                {command.isRunning && <span class="loading loading-spinner" />}
                {confirm}
              </button>
            )}
          </Form>
        </div>
      </dialog>
      {/* after the dialog: as the last child the button gets the rounded end of a `join` */}
      <button type="button" class={buttonClass ?? "btn btn-ghost text-error"} popovertarget={id} aria-label={ariaLabel}>
        {label}
      </button>
    </>
  );
});
