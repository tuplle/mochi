import { component$ } from "@qwik.dev/core";
import { Form } from "@qwik.dev/router";
import type { useRename } from "~/routes/layout";
import { m } from "~/lib/i18n/m";

export const NameForm = component$<{ rename: ReturnType<typeof useRename>; value: string }>(({ rename, value }) => (
  <Form action={rename} class="join w-full">
    {/* maxLength counts UTF-16 units: the limit of 60 characters is checked on the server */}
    <label class="input join-item w-full">
      <span class="label">{m.field_person_name()}</span>
      <input
        type="text"
        name="name"
        required
        maxLength={120}
        pattern=".*\S.*"
        title={m.field_person_name_title()}
        value={value}
      />
    </label>
    <button class="btn btn-primary join-item">{m.common_save()}</button>
  </Form>
));
