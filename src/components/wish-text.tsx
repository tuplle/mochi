import { formatPrice } from "~/lib/i18n/format";
import { PriorityBadge } from "./priority";

/** What a wish says, the same for the owner, a guest and a visitor. A plain function, not a component. */
export function WishText({
  item,
  class: layout,
}: {
  item: { name: string; url: string | null; priority: number | null; price: string | null; description: string | null };
  class?: string;
}) {
  return (
    <div class={layout}>
      <div class="font-bold break-words">
        {item.url ? (
          <a class="link" href={item.url} target="_blank" rel="noopener noreferrer nofollow">
            {item.name}
          </a>
        ) : (
          item.name
        )}
      </div>
      <PriorityBadge priority={item.priority} />
      {item.price && <div class="text-neutral text-sm">{formatPrice(item.price)}</div>}
      {item.description && <div class="text-neutral text-sm break-words whitespace-pre-line">{item.description}</div>}
    </div>
  );
}
