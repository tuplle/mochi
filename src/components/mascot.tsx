const INK = "#2f2340";
const PRIMARY = "#6647b5";
const LINE = "#cbb8f2";

const BODY = "M60 18C88 18 108 44 108 67C108 83 90 88 60 88S12 83 12 67C12 44 32 18 60 18Z";

const body =
  `<ellipse cx="60" cy="92" rx="40" ry="4" fill="${PRIMARY}" opacity=".12"/>` +
  `<path d="${BODY}" fill="#fff"/>` +
  `<path d="M13 72C20 84 38 86 60 86S100 84 107 72C106 84 89 88 60 88S14 84 13 72Z" fill="#e9def5"/>` +
  `<path d="${BODY}" fill="none" stroke="${LINE}" stroke-width="2"/>` +
  `<ellipse cx="38" cy="36" rx="9" ry="4.5" transform="rotate(-38 38 36)" fill="#f5eaff"/>`;

const stroke = (d: string, color = INK, width = 2.6) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

const cheeks = (y = 66, left = 33, right = 87, fill = "#fdbce2") =>
  `<ellipse cx="${left}" cy="${y}" rx="6" ry="3.8" fill="${fill}"/>` +
  `<ellipse cx="${right}" cy="${y}" rx="6" ry="3.8" fill="${fill}"/>`;

const eyes = (y: number, r: number) =>
  [45, 75]
    .map(
      (x) =>
        `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}"/>` +
        `<circle cx="${x + r * 0.35}" cy="${y - r * 0.35}" r="${r * 0.33}" fill="#fff"/>`,
    )
    .join("");

const POSES = {
  happy: body + eyes(57, 4) + stroke("M54 65Q60 71 66 65") + cheeks(),
  sleepy:
    body +
    stroke("M40 57Q45 61 50 57M70 57Q75 61 80 57") +
    `<circle cx="60" cy="67" r="2.2" fill="${INK}"/>` +
    stroke("M96 24h10l-10 10h10", PRIMARY) +
    stroke("M108 9h7l-7 7h7", PRIMARY, 2.2) +
    cheeks(),
  surprised:
    body +
    eyes(55, 5) +
    `<ellipse cx="60" cy="69" rx="4" ry="5" fill="${INK}"/>` +
    stroke("M93 23l3-8M99 31l8-5M103 42h9", PRIMARY, 3) +
    cheeks(),
  celebrating:
    body +
    stroke("M40 59Q45 51 50 59M70 59Q75 51 80 59", INK, 3) +
    `<path d="M52 64Q60 78 68 64Z" fill="${INK}"/>` +
    `<ellipse cx="60" cy="69" rx="3.5" ry="2" fill="#f4a0c8"/>` +
    `<circle cx="16" cy="32" r="3.5" fill="${PRIMARY}"/>` +
    `<circle cx="104" cy="30" r="3.5" fill="#fdbce2"/>` +
    `<rect x="22" y="12" width="5" height="9" rx="1.5" transform="rotate(-30 24.5 16.5)" fill="#fdbce2"/>` +
    `<rect x="94" y="10" width="5" height="9" rx="1.5" transform="rotate(30 96.5 14.5)" fill="${PRIMARY}"/>` +
    `<circle cx="36" cy="7" r="2.8" fill="#4a7f68"/>` +
    `<circle cx="84" cy="6" r="3" fill="#b7efd3" stroke="#4a7f68"/>` +
    `<path d="M5 52l9-3-3 8z" fill="#b7efd3" stroke="#4a7f68"/>` +
    cheeks(),
  peeking:
    `<path d="M18 74C18 49 37 32 60 32S102 49 102 74Z" fill="#fff" stroke="${LINE}" stroke-width="2"/>` +
    `<ellipse cx="39" cy="48" rx="8" ry="4" transform="rotate(-38 39 48)" fill="#f5eaff"/>` +
    eyes(58, 4) +
    stroke("M56 65Q60 69 64 65") +
    cheeks(65) +
    stroke("M8 74H112", PRIMARY, 3.5),
  shy:
    body +
    stroke("M41 52l9 5-9 5M79 52l-9 5 9 5", INK, 3) +
    stroke("M55 69Q57.5 66.5 60 69T65 69", INK, 2.4) +
    cheeks(68, 32, 88, "#f4a0c8"),
};

export type MascotPose = keyof typeof POSES;

/** The mascot. Decorative: the text next to it says what happened. A plain function, not a component. */
export function Mascot({ pose, class: extra = "w-32" }: { pose: MascotPose; class?: string }) {
  return (
    <span
      aria-hidden="true"
      class={`block shrink-0 [&>svg]:block [&>svg]:h-auto [&>svg]:w-full ${extra}`}
      dangerouslySetInnerHTML={`<svg viewBox="0 0 120 100">${POSES[pose]}</svg>`}
    />
  );
}
