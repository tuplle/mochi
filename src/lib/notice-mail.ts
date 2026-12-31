/**
 * E-mail about lists that were deleted while somebody had a gift on them. The
 * `notices` table is the queue; only the auth role may take from it, and each
 * notice is handed out once (a failed send is logged, not retried).
 */
import type { Pool } from "pg";
import type { MailSender } from "./mail";
import { mailHtml } from "./mail-html";

interface QueuedGift {
  email: string;
  list_title: string;
  item_name: string;
  share: string | null;
}

const shareText = (share: QueuedGift["share"]) => (share === null ? "no share set" : `your share: ${Number(share)} %`);
const bullets = (lines: string[]) => lines.map((line) => `- ${line}`).join("\n");

export async function sendNoticeMails(authPool: Pool, sendMail: MailSender): Promise<void> {
  const { rows } = await authPool.query<QueuedGift>("select * from take_notice_mails()");
  const byEmail = new Map<string, QueuedGift[]>();
  for (const gift of rows) byEmail.set(gift.email, [...(byEmail.get(gift.email) ?? []), gift]);

  for (const [to, gifts] of byEmail) {
    const lists = [...new Set(gifts.map((g) => g.list_title))];
    const items = lists.map((title) => ({
      heading: `“${title}”`,
      lines: gifts.filter((g) => g.list_title === title).map((g) => `${g.item_name} (${shareText(g.share)})`),
    }));
    const intro = "A list was deleted, and with it these gifts you were part of:";
    const text = items.map((i) => `${i.heading}\n${bullets(i.lines)}`).join("\n\n");
    const titles = lists.map((t) => `“${t}”`).join(", ");
    await sendMail({
      to,
      subject: `Mochi: deleted ${titles}`,
      text: `${intro}\n\n${text}\n`,
      html: mailHtml({ title: "A list was deleted", paragraphs: [intro], items }),
    }).catch((error: unknown) => console.error("sending a notice e-mail failed:", (error as Error).message));
  }
}
