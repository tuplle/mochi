import { component$ } from "@qwik.dev/core";
import { routeLoader$, type DocumentHead, type RequestHandler } from "@qwik.dev/router";
import { EmptyState } from "~/components/empty-state";
import { ListCard } from "~/components/list-card";
import { OpenLink } from "~/components/open-link";
import { getDb } from "~/lib/db/server";
import { loginUrl } from "~/lib/redirect";
import { listMyLists } from "~/lib/services/wishlist";
import { currentUserId } from "~/lib/session";
import { useOpenLink } from "../layout";

export const onRequest: RequestHandler = (ev) => {
  if (!currentUserId(ev)) throw ev.redirect(302, loginUrl("/shared/"));
};

export const useSharedLists = routeLoader$(async (ev) => {
  const userId = currentUserId(ev);
  if (!userId) return [];
  return (await listMyLists(getDb(ev.env), userId)).filter((l) => !l.isOwner);
});

export default component$(() => {
  const lists = useSharedLists();
  const openLink = useOpenLink();
  return (
    <div class="flex flex-col gap-6">
      <h1 class="text-2xl font-bold">Shared with me</h1>
      {lists.value.length === 0 ? (
        <EmptyState
          pose="sleepy"
          title="Nothing shared with you yet"
          text="When somebody sends you a link, their list shows up here."
        />
      ) : (
        <section>
          {/* the cards are `h3`: no level is skipped */}
          <h2 class="sr-only">Lists</h2>
          <ul class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {lists.value.map((list) => (
              <li key={list.id} class="min-w-0">
                <ListCard list={list} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <div class="w-full max-w-xl">
        <OpenLink open={openLink} />
      </div>
    </div>
  );
});

export const head: DocumentHead = { title: "Shared with me · Mochi" };
