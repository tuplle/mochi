import { $, component$, useOnDocument, useSignal } from "@qwik.dev/core";
import { Link, routeLoader$, server$, type DocumentHead, type RequestHandler } from "@qwik.dev/router";
import { getDb } from "~/lib/db/server";
import { loginUrl } from "~/lib/redirect";
import { activityFeed, type FeedEntry } from "~/lib/services/activity";
import { currentUserId } from "~/lib/session";

export const onRequest: RequestHandler = (ev) => {
  if (!currentUserId(ev)) throw ev.redirect(302, loginUrl("/activity/"));
};

export const useFeed = routeLoader$(async (ev) => {
  const entries = await activityFeed(getDb(ev.env), currentUserId(ev)!);
  const days: { day: string; entries: FeedEntry[] }[] = [];
  for (const entry of entries) {
    // the server's time zone: set TZ where it runs
    const day = new Date(entry.at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    if (days.at(-1)?.day !== day) days.push({ day, entries: [] });
    days.at(-1)!.entries.push(entry);
  }
  return { days, newest: entries[0]?.at ?? "" };
});

const newestActivity = server$(async function () {
  const userId = currentUserId(this);
  return userId ? ((await activityFeed(getDb(this.env), userId, 1))[0]?.at ?? "") : "";
});

/** The list is named under the sentence, so it is not repeated here. */
function sentence({ type, actorName, itemName, share }: FeedEntry): string {
  const who = actorName ?? "Someone";
  const mine = share === null ? "" : ` (your share: ${share} %)`;
  switch (type) {
    case "guest_joined":
      return `${who} joined your list`;
    case "guest_left":
      return `${who} left your list`;
    case "item_added":
      return `${who} added ${itemName}`;
    case "item_received":
      return `${who} received ${itemName}`;
    case "item_reserved":
      return `${itemName} was reserved`;
    case "item_released":
      return `${itemName} is free again`;
    case "pool_joined":
      return `${who} joined the gift for ${itemName}`;
    case "pool_left":
      return `${who} left the gift for ${itemName}`;
    case "join_requested":
      return `${who} asks to join the gift for ${itemName}`;
    case "join_approved":
      return `Your request to join the gift for ${itemName} was approved`;
    case "join_declined":
      return `Your request to join the gift for ${itemName} was declined`;
    case "wish_changed":
      return `${itemName} was changed (name, price or link), and you are chipping in for it`;
    case "wish_removed":
      return `${itemName} was removed from the list, together with your gift${mine}`;
    case "list_deleted":
      return `The list was deleted, together with your gift for ${itemName}${mine}`;
  }
}

export default component$(() => {
  const feed = useFeed();
  const hasNews = useSignal(false);

  // not real time: ask once when the tab comes back into view
  useOnDocument(
    "visibilitychange",
    $(async () => {
      if (document.visibilityState !== "visible") return;
      const newest = await newestActivity();
      // entries can also disappear (a removed wish): only a newer one is news
      hasNews.value = newest > feed.value.newest;
    }),
  );

  return (
    <div class="flex flex-col gap-4">
      <h1 class="text-2xl font-bold">Activity</h1>

      {hasNews.value && (
        <div role="status" class="alert alert-info">
          <span>There is new activity.</span>
          <button type="button" class="btn btn-sm" onClick$={() => location.reload()}>
            Refresh
          </button>
        </div>
      )}

      {feed.value.days.length === 0 && (
        <div class="rounded-box bg-base-100 p-6 text-center shadow-sm">
          Nothing here yet. New wishes, gift news and people joining your lists show up here.
        </div>
      )}

      {feed.value.days.map(({ day, entries }) => (
        <section key={day} class="flex flex-col gap-2">
          <h2 class="text-sm font-semibold opacity-70">{day}</h2>
          <ul class="list rounded-box bg-base-100 shadow-sm">
            {entries.map((entry) => (
              <li key={entry.id} class="list-row">
                <div class="list-col-grow">
                  <div>{sentence(entry)}</div>
                  {entry.listId ? (
                    <Link href={`/lists/${entry.listId}/`} class="link text-sm opacity-70">
                      {entry.listTitle}
                    </Link>
                  ) : (
                    <div class="text-sm opacity-70">{entry.listTitle}</div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
});

export const head: DocumentHead = { title: "Activity · Mochi" };
