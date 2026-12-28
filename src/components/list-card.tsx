import { component$ } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Gift } from "lucide-static";
import type { ListSummary } from "~/lib/services/wishlist";
import { EventDate } from "./event-date";
import { Icon } from "./icon";

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** One list on the overview pages; the whole card opens it. */
export const ListCard = component$<{ list: ListSummary }>(({ list }) => (
  <Link
    href={`/lists/${list.id}/`}
    class="card bg-base-100 shadow-bloom focus-visible:outline-primary hover:bg-base-200 h-full min-w-0 focus-visible:outline-2"
  >
    <div class="card-body gap-2 wrap-anywhere">
      <div class="bg-base-300 text-neutral grid size-11 place-items-center rounded-full">
        <Icon svg={Gift} />
      </div>
      <h3 class="text-lg font-bold">{list.title}</h3>
      {list.ownerName && <div class="text-neutral">{`${list.ownerName}'s list`}</div>}
      {list.description && <div class="text-neutral line-clamp-2">{list.description}</div>}
      <EventDate date={list.eventDate} />
      <div class="text-neutral mt-auto text-sm">
        {count(list.wishCount, "wish", "wishes") +
          (list.joinedCount ? ` · ${count(list.joinedCount, "person", "people")} joined` : "")}
      </div>
    </div>
  </Link>
));
