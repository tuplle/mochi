import { component$ } from "@qwik.dev/core";
import { Form, type ActionStore } from "@qwik.dev/router";

/** For a link that arrived as text: in a chat that does not make it clickable, or copied on another device. */
export const OpenLink = component$<{ open: ActionStore<any, any, boolean> }>(({ open }) => (
  <Form action={open} class="flex flex-col gap-2 text-left">
    <label class="text-neutral text-sm" for="open-link">
      Got a link to someone's list?
    </label>
    <div class="join w-full">
      <input
        id="open-link"
        class="input join-item w-full"
        type="text"
        name="link"
        required
        placeholder="Paste it here"
        aria-invalid={open.value?.failed ? "true" : undefined}
        aria-describedby={open.value?.failed ? "open-link-error" : undefined}
      />
      <button class="btn btn-soft btn-primary join-item">Open</button>
    </div>
    {open.value?.failed && (
      <div id="open-link-error" role="alert" class="alert alert-error">
        <span>That is not a link to a Mochi list.</span>
      </div>
    )}
  </Form>
));
