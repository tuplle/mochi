/**
 * E-mail about lists that were deleted while somebody had a gift on them. The
 * `notices` table is the queue; only the auth role may take from it, and each
 * notice is handed out once (a failed send is logged, not retried).
 */
import type { Pool } from "pg";
import type { MailSender } from "./mail";

interface QueuedGift {
  email: string;
  list_title: string;
  item_name: string;
  share: string | null;
}

export async function sendNoticeMails(authPool: Pool, sendMail: MailSender): Promise<void> {
  const { rows } = await authPool.query<QueuedGift>("select * from take_notice_mails()");
  const byEmail = new Map<string, QueuedGift[]>();
  for (const gift of rows) byEmail.set(gift.email, [...(byEmail.get(gift.email) ?? []), gift]);

  for (const [to, gifts] of byEmail) {
    const lists = [...new Set(gifts.map((g) => g.list_title))];
    const text = lists
      .map((title) => {
        const lines = gifts
          .filter((g) => g.list_title === title)
          .map((g) => `- ${g.item_name} (${g.share === null ? "no share set" : `your share: ${Number(g.share)} %`})`);
        return `“${title}”\n${lines.join("\n")}`;
      })
      .join("\n\n");
    await sendMail({
      to,
      subject: `Mochi: deleted ${lists.map((t) => `“${t}”`).join(", ")}`,
      text: `A list was deleted, and with it these gifts you were part of:\n\n${text}\n`,
    }).catch((error: unknown) => console.error("sending a notice e-mail failed:", (error as Error).message));
  }
}
