import { cleanIcon, WISH_ICON_KEYS, WISH_ICONS } from "~/lib/wish-icons";

// the tile's colour comes with the icon; full class names so that Tailwind finds them
const TONES = [
  "bg-primary/15 text-primary",
  "bg-secondary text-secondary-content",
  "bg-accent text-accent-content",
  "bg-info text-info-content",
];

/** The picture of a wish. Decorative: the name next to it says what it is. */
export function WishIcon({ icon, class: extra = "" }: { icon: string | null; class?: string }) {
  const key = cleanIcon(icon) ?? "gift";
  const tone = TONES[WISH_ICON_KEYS.indexOf(key) % TONES.length];
  return (
    <span
      aria-hidden="true"
      class={`rounded-box grid size-11 shrink-0 place-items-center [&>svg]:size-5 ${tone} ${extra}`}
      dangerouslySetInnerHTML={WISH_ICONS[key].svg}
    />
  );
}
