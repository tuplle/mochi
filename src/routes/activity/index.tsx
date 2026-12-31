import { $, component$, useOnDocument, useSignal } from "@qwik.dev/core";
import { Link, routeLoader$, server$, type DocumentHead, type RequestHandler } from "@qwik.dev/router";
import {
  Check,
  Gift,
  Hand,
  Lock,
  LockOpen,
  PartyPopper,
  Pencil,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-static";
import { EmptyState } from "~/components/empty-state";
import { Icon } from "~/components/icon";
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

// a function: see `places` in layout.tsx
const icons = (): Record<FeedEntry["type"], string> => ({
  guest_joined: UserPlus,
  guest_left: UserMinus,
  item_added: Gift,
  item_received: PartyPopper,
  item_reserved: Lock,
  item_released: LockOpen,
  pool_joined: Users,
  pool_left: UserMinus,
  join_requested: Hand,
  join_approved: Check,
  join_declined: X,
  wish_changed: Pencil,
  wish_removed: Trash2,
  list_deleted: Trash2,
});

/** The list is named under the sentence, so it is not repeated here. */
function sentence({ type, actorName, itemName, share }: FeedEntry): string {
  const who = actorName ?? "Someone";
  const mine = share === null ? "" : ` (your share: ${share}%)`;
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
    <div class="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <h1 class="text-2xl font-bold">Activity</h1>

      {hasNews.value && (
        <output class="alert alert-info">
          <span>There is new activity.</span>
          <button type="button" class="btn btn-primary" onClick$={() => location.reload()}>
            Refresh
          </button>
        </output>
      )}

      {feed.value.days.length === 0 && (
        <EmptyState
          pose="sleepy"
          title="Nothing here yet"
          text="New wishes, gift news and people joining your lists show up here."
        />
      )}

      {feed.value.days.map(({ day, entries }) => (
        <section key={day} class="flex flex-col gap-2">
          <h2 class="text-neutral text-sm font-bold">{day}</h2>
          <ul class="list rounded-box bg-base-100 shadow-bloom">
            {entries.map((entry) => (
              <li key={entry.id} class="list-row items-center">
                <span class="bg-base-300 text-primary grid size-10 place-items-center rounded-full">
                  <Icon svg={icons()[entry.type]} />
                </span>
                <div class="list-col-grow min-w-0 wrap-anywhere">
                  <div>{sentence(entry)}</div>
                  {entry.listId ? (
                    <Link href={`/lists/${entry.listId}/`} class="link text-neutral text-sm">
                      {entry.listTitle}
                    </Link>
                  ) : (
                    <div class="text-neutral text-sm">{entry.listTitle}</div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {feed.value.days.length > 0 && <p class="text-neutral text-center">You're all caught up.</p>}
    </div>
  );
});

export const head: DocumentHead = { title: "Activity · Mochi" };
