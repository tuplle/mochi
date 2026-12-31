import { component$ } from "@qwik.dev/core";
import { useHttpStatus, type DocumentHead } from "@qwik.dev/router";
import { EmptyState } from "~/components/empty-state";
import { m } from "~/lib/i18n/m";

/** The error's own message is never shown: it may say more than a visitor should read. */
export default component$(() => {
  const { status } = useHttpStatus();
  const tooMany = status === 429;
  let text = m.error_page_retry();
  if (tooMany) text = m.error_page_wait();
  else if (status === 403) text = m.error_page_refused();
  return (
    <div class="mx-auto w-full max-w-md">
      <EmptyState page pose="surprised" title={tooMany ? m.error_page_too_many() : m.error_page_title()} text={text}>
        <a href="/" class="btn btn-primary">
          {m.app_back()}
        </a>
      </EmptyState>
    </div>
  );
});

export const head: DocumentHead = () => ({ title: m.error_page_meta() });
