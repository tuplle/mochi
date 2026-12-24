/** The tags a chat or a social network reads to preview a link. Nothing about a list goes in: previews are stored by strangers. */
export const socialMeta = (origin: string, title: string, description: string) => [
  { name: "description", content: description },
  { property: "og:type", content: "website" },
  { property: "og:site_name", content: "Mochi" },
  { property: "og:title", content: title },
  { property: "og:description", content: description },
  { property: "og:image", content: `${origin}/og.png` },
  { property: "og:image:width", content: "1200" },
  { property: "og:image:height", content: "630" },
  { name: "twitter:card", content: "summary_large_image" },
];
