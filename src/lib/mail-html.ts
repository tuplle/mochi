/**
 * The HTML version of the e-mails, next to the plain text. Inline styles only,
 * no images and nothing loaded from elsewhere: opening a mail tells nobody.
 * The colours are those of the theme in `global.css` (mail clients know no variables).
 */
import type { Locale } from "./i18n/locale";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => ENTITIES[c]);

const MUTED = "color:#494552;font-size:14px";

/** Every value is plain text: it is escaped here, so callers must not escape or add markup. */
export function mailHtml(mail: {
  /** the language of everything in the mail */
  lang: Locale;
  title: string;
  paragraphs: string[];
  button?: { label: string; url: string };
  items?: { heading: string; lines: string[] }[];
  footer?: string;
}): string {
  const { lang, title, paragraphs, button, items = [], footer } = mail;
  const paragraph = (text: string, style = "") => `<p style="margin:0 0 16px;${style}">${escapeHtml(text)}</p>`;
  const bullets = (lines: string[]) => lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("");
  const list = items
    .map(
      ({ heading, lines }) =>
        `<h2 style="margin:16px 0 4px;font-size:16px">${escapeHtml(heading)}</h2>` +
        `<ul style="margin:0 0 16px;padding-left:20px">${bullets(lines)}</ul>`,
    )
    .join("");
  // `data-mt-no-track`: Mailtrap leaves the link as it is, it carries a sign-in or invitation token
  const link = button
    ? `<p style="margin:24px 0"><a data-mt-no-track href="${escapeHtml(button.url)}" style="display:inline-block;padding:12px 24px;border-radius:32px;background:#6647b5;color:#ffffff;font-weight:700;text-decoration:none">${escapeHtml(button.label)}</a></p>`
    : "";

  return (
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head>` +
    `<body style="margin:0;padding:24px;background:#fef7ff;color:#1f1929;font-family:'Nunito Sans',system-ui,sans-serif;font-size:16px;line-height:1.5">` +
    `<div style="max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border-radius:24px;overflow-wrap:anywhere">` +
    `<p style="margin:0 0 16px;color:#6647b5;font-size:20px;font-weight:800">Mochi</p>` +
    `<h1 style="margin:0 0 16px;font-size:20px">${escapeHtml(title)}</h1>` +
    paragraphs.map((p) => paragraph(p)).join("") +
    list +
    link +
    (footer ? paragraph(footer, MUTED) : "") +
    `</div></body></html>`
  );
}
