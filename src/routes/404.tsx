import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { EmptyState } from "~/components/empty-state";

export default component$(() => (
  <div class="mx-auto w-full max-w-md">
    <EmptyState
      page
      pose="surprised"
      title="Page not found"
      text="It may have been removed, or the address has a typo."
    >
      {/* a full page load: nothing of the failed request is worth keeping */}
      <a href="/" class="btn btn-primary">
        Back to Mochi
      </a>
    </EmptyState>
  </div>
));

export const head: DocumentHead = { title: "Page not found · Mochi" };
