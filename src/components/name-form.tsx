import { component$ } from "@qwik.dev/core";
import { Form } from "@qwik.dev/router";
import type { useRename } from "~/routes/layout";

export const NameForm = component$<{ rename: ReturnType<typeof useRename>; value: string }>(({ rename, value }) => (
  <Form action={rename} class="join w-full">
    {/* maxLength counts UTF-16 units: the limit of 60 characters is checked on the server */}
    <input
      type="text"
      name="name"
      class="input join-item w-full"
      aria-label="Your name"
      required
      maxLength={120}
      pattern=".*\S.*"
      title="Enter your name"
      value={value}
    />
    <button class="btn btn-primary join-item">Save</button>
  </Form>
));
