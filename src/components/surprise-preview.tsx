import { WishIcon } from "~/components/wish-icon";
import { WishText } from "~/components/wish-text";

// made up: the landing page has no data
const WISH = { name: "Trail running shoes", url: null, priority: null, price: "89.90", description: null };

const VIEWS = [
  { who: "What you see", reserved: false },
  { who: "What your friends see", reserved: true },
];

/** The promise in one picture: the same wish for its owner and for the others. A plain function, not a component. */
export function SurprisePreview() {
  return (
    <section class="flex flex-col gap-3">
      <h2 class="text-lg font-bold">One wish, two views</h2>
      <div class="grid gap-4 sm:grid-cols-2">
        {VIEWS.map(({ who, reserved }) => (
          // the body is the figure itself: a caption has to be its direct child
          <figure key={who} class="card card-body bg-base-100 shadow-bloom gap-3 p-4">
            <figcaption class="text-neutral text-sm">{who}</figcaption>
            <div class="flex items-start gap-3">
              <WishIcon icon="shoes" />
              <WishText item={WISH} class="min-w-0 flex-1" />
              {reserved && <span class="badge badge-neutral">Reserved</span>}
            </div>
          </figure>
        ))}
      </div>
    </section>
  );
}
