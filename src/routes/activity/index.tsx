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
import { formatInstantDay } from "~/lib/format-day";
import { formatPercent, personName } from "~/lib/i18n/format";
import { loginUrl } from "~/lib/redirect";
import { activityFeed, type FeedEntry } from "~/lib/services/activity";
import { currentUserId } from "~/lib/session";
import { m } from "~/lib/i18n/m";

export const onRequest: RequestHandler = (ev) => {
  if (!currentUserId(ev)) throw ev.redirect(302, loginUrl("/activity/"));
};

export const useFeed = routeLoader$(async (ev) => {
  const entries = await activityFeed(getDb(ev.env), currentUserId(ev)!);
  const days: { day: string; entries: FeedEntry[] }[] = [];
  for (const entry of entries) {
    // the server's time zone: set TZ where it runs
    const day = formatInstantDay(entry.at);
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
  const name = personName(actorName);
  const item = itemName ?? "";
  switch (type) {
    case "guest_joined":
      return m.feed_guest_joined({ name });
    case "guest_left":
      return m.feed_guest_left({ name });
    case "item_added":
      return m.feed_item_added({ name, item });
    case "item_received":
      return m.feed_item_received({ name, item });
    case "item_reserved":
      return m.feed_item_reserved({ item });
    case "item_released":
      return m.feed_item_released({ item });
    case "pool_joined":
      return m.feed_pool_joined({ name, item });
    case "pool_left":
      return m.feed_pool_left({ name, item });
    case "join_requested":
      return m.feed_join_requested({ name, item });
    case "join_approved":
      return m.feed_join_approved({ item });
    case "join_declined":
      return m.feed_join_declined({ item });
    case "wish_changed":
      return m.feed_wish_changed({ item });
    case "wish_removed":
      return share === null
        ? m.feed_wish_removed({ item })
        : m.feed_wish_removed_share({ item, share: formatPercent(share) });
    case "list_deleted":
      return share === null
        ? m.feed_list_deleted({ item })
        : m.feed_list_deleted_share({ item, share: formatPercent(share) });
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
      <h1 class="text-2xl font-bold">{m.activity_title()}</h1>

      {hasNews.value && (
        <output class="alert alert-info">
          <span>{m.activity_new()}</span>
          <button type="button" class="btn btn-primary" onClick$={() => location.reload()}>
            {m.activity_refresh()}
          </button>
        </output>
      )}

      {feed.value.days.length === 0 && (
        <EmptyState pose="sleepy" title={m.activity_empty_title()} text={m.activity_empty_text()} />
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

      {feed.value.days.length > 0 && <p class="text-neutral text-center">{m.activity_done()}</p>}
    </div>
  );
});

export const head: DocumentHead = () => ({ title: m.activity_meta() });
