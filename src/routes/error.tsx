import { component$ } from "@qwik.dev/core";
import { useHttpStatus, type DocumentHead } from "@qwik.dev/router";
import { EmptyState } from "~/components/empty-state";

/** The error's own message is never shown: it may say more than a visitor should read. */
export default component$(() => {
  const { status } = useHttpStatus();
  const tooMany = status === 429;
  return (
    <div class="mx-auto w-full max-w-md">
      <EmptyState
        page
        pose="surprised"
        title={tooMany ? "Too many requests" : "Something went wrong"}
        text={
          tooMany
            ? "Wait a minute and try again."
            : status === 403
              ? "That could not be sent. Open the page again and retry."
              : "Try again in a moment."
        }
      >
        <a href="/" class="btn btn-primary">
          Back to Mochi
        </a>
      </EmptyState>
    </div>
  );
});

export const head: DocumentHead = { title: "Something went wrong · Mochi" };
