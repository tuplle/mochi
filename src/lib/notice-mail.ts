/**
 * E-mail about lists that were deleted while somebody had a gift on them. The
 * `notices` table is the queue; only the auth role may take from it, and each
 * notice is handed out once (a failed send is logged, not retried).
 */
import type { Pool } from "pg";
import { formatPercent } from "./i18n/format";
import { toLocale, type Locale } from "./i18n/locale";
import { m } from "./i18n/m";
import type { MailSender } from "./mail";
import { mailHtml } from "./mail-html";

interface QueuedGift {
  email: string;
  list_title: string;
  item_name: string;
  share: string | null;
  /** of the recipient's account; null until a page was seen */
  locale: string | null;
}

const shareText = (share: QueuedGift["share"], locale: Locale) =>
  share === null
    ? m.mail_no_share({}, { locale })
    : m.mail_share({ share: formatPercent(Number(share), locale) }, { locale });
const bullets = (lines: string[]) => lines.map((line) => `- ${line}`).join("\n");

export async function sendNoticeMails(authPool: Pool, sendMail: MailSender): Promise<void> {
  const { rows } = await authPool.query<QueuedGift>("select * from take_notice_mails()");
  const byEmail = new Map<string, QueuedGift[]>();
  for (const gift of rows) byEmail.set(gift.email, [...(byEmail.get(gift.email) ?? []), gift]);

  for (const [to, gifts] of byEmail) {
    // the recipient's language, not that of whoever deleted the list
    const locale = toLocale(gifts[0].locale);
    const quoted = (title: string) => m.mail_quoted({ title }, { locale });
    const lists = [...new Set(gifts.map((g) => g.list_title))];
    const items = lists.map((title) => ({
      heading: quoted(title),
      lines: gifts.filter((g) => g.list_title === title).map((g) => `${g.item_name} (${shareText(g.share, locale)})`),
    }));
    const intro = m.mail_deleted_intro({}, { locale });
    const text = items.map((i) => `${i.heading}\n${bullets(i.lines)}`).join("\n\n");
    await sendMail({
      to,
      subject: m.mail_deleted_subject({ count: lists.length, titles: lists.map(quoted).join(", ") }, { locale }),
      text: `${intro}\n\n${text}\n`,
      html: mailHtml({ lang: locale, title: m.mail_deleted_title({}, { locale }), paragraphs: [intro], items }),
    }).catch((error: unknown) => console.error("sending a notice e-mail failed:", (error as Error).message));
  }
}
