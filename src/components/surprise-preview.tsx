import { WishIcon } from "~/components/wish-icon";
import { WishText } from "~/components/wish-text";
import { m } from "~/lib/i18n/m";

/** The promise in one picture: the same wish for its owner and for the others. A plain function, not a component. */
export function SurprisePreview() {
  // made up: the landing page has no data
  const wish = { name: m.preview_wish(), url: null, priority: null, price: "89.90", description: null };
  const views = [
    { who: m.preview_owner(), reserved: false },
    { who: m.preview_friends(), reserved: true },
  ];
  return (
    <section class="flex flex-col gap-3">
      <h2 class="text-lg font-bold">{m.preview_title()}</h2>
      <div class="grid gap-4 sm:grid-cols-2">
        {views.map(({ who, reserved }) => (
          // the body is the figure itself: a caption has to be its direct child
          <figure key={who} class="card card-body bg-base-100 shadow-bloom gap-3 p-4">
            <figcaption class="text-neutral text-sm">{who}</figcaption>
            <div class="flex items-start gap-3">
              <WishIcon icon="shoes" />
              <WishText item={wish} class="min-w-0 flex-1" />
              {reserved && <span class="badge badge-neutral">{m.wish_reserved()}</span>}
            </div>
          </figure>
        ))}
      </div>
    </section>
  );
}
