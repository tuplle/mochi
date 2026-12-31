import { component$ } from "@qwik.dev/core";
import { useHttpStatus, type DocumentHead } from "@qwik.dev/router";
import { EmptyState } from "~/components/empty-state";

/** The error's own message is never shown: it may say more than a visitor should read. */
export default component$(() => {
  const { status } = useHttpStatus();
  const tooMany = status === 429;
  let text = "Try again in a moment.";
  if (tooMany) text = "Wait a minute and try again.";
  else if (status === 403) text = "That could not be sent. Open the page again and retry.";
  return (
    <div class="mx-auto w-full max-w-md">
      <EmptyState page pose="surprised" title={tooMany ? "Too many requests" : "Something went wrong"} text={text}>
        <a href="/" class="btn btn-primary">
          Back to Mochi
        </a>
      </EmptyState>
    </div>
  );
});

export const head: DocumentHead = { title: "Something went wrong · Mochi" };
