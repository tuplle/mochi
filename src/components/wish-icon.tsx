import { cleanIcon, WISH_ICON_KEYS, WISH_ICONS } from "~/lib/wish-icons";

// the tile's colour comes with the icon; full class names so that Tailwind finds them
const TONES = ["bg-primary/15", "bg-secondary/15", "bg-accent/25", "bg-info/25", "bg-success/25", "bg-warning/25"];

/** The picture of a wish. Decorative: the name next to it says what it is. */
export function WishIcon({ icon, class: extra = "" }: { icon: string | null; class?: string }) {
  const key = cleanIcon(icon) ?? "gift";
  const tone = TONES[WISH_ICON_KEYS.indexOf(key) % TONES.length];
  return (
    <span
      aria-hidden="true"
      class={`rounded-box grid size-10 shrink-0 place-items-center [&>svg]:size-5 ${tone} ${extra}`}
      dangerouslySetInnerHTML={WISH_ICONS[key].svg}
    />
  );
}
