import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { EmptyState } from "~/components/empty-state";
import { m } from "~/lib/i18n/m";

export default component$(() => (
  <div class="mx-auto w-full max-w-md">
    <EmptyState page pose="surprised" title={m.not_found_title()} text={m.not_found_text()}>
      {/* a full page load: nothing of the failed request is worth keeping */}
      <a href="/" class="btn btn-primary">
        {m.app_back()}
      </a>
    </EmptyState>
  </div>
));

export const head: DocumentHead = () => ({ title: m.not_found_meta() });
