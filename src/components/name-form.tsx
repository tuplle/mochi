import { component$ } from "@qwik.dev/core";
import { Form } from "@qwik.dev/router";
import type { useRename } from "~/routes/layout";

export const NameForm = component$<{ rename: ReturnType<typeof useRename>; value: string }>(({ rename, value }) => (
  <Form action={rename} class="join w-full">
    {/* maxLength counts UTF-16 units: the limit of 60 characters is checked on the server */}
    <label class="input join-item w-full">
      <span class="label">Name</span>
      <input type="text" name="name" required maxLength={120} pattern=".*\S.*" title="Enter your name" value={value} />
    </label>
    <button class="btn btn-primary join-item">Save</button>
  </Form>
));
