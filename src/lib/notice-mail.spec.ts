import type { Pool } from "pg";
import { expect, test, vi } from "vitest";
import type { MailMessage } from "./mail";
import { sendNoticeMails } from "./notice-mail";

const queue = (rows: { email: string; list_title: string; item_name: string; share: string | null }[]) =>
  ({ query: vi.fn().mockResolvedValue({ rows }) }) as unknown as Pool;

test("sends one e-mail per person, grouped by list", async () => {
  const sent: MailMessage[] = [];
  const pool = queue([
    { email: "a@example.test", list_title: "Birthday", item_name: "Bike", share: "33.34" },
    { email: "b@example.test", list_title: "Birthday", item_name: "Bike", share: "33.33" },
    { email: "a@example.test", list_title: "Wedding", item_name: "Vase", share: null },
    { email: "a@example.test", list_title: "Birthday", item_name: "Book", share: "50.00" },
  ]);

  await sendNoticeMails(pool, async (m) => void sent.push(m));

  expect(pool.query).toHaveBeenCalledWith("select * from take_notice_mails()");
  expect(sent).toEqual([
    {
      to: "a@example.test",
      html: expect.stringMatching(
        />A list was deleted<\/h1><p[^>]*>A list was deleted, and with it these gifts you were part of:<\/p>.*<li>Bike/,
      ),
      subject: "Mochi: deleted “Birthday”, “Wedding”",
      text:
        "A list was deleted, and with it these gifts you were part of:\n\n" +
        "“Birthday”\n- Bike (your share: 33.34 %)\n- Book (your share: 50 %)\n\n" +
        "“Wedding”\n- Vase (no share set)\n",
    },
    {
      to: "b@example.test",
      html: expect.stringMatching(
        />A list was deleted<\/h1><p[^>]*>A list was deleted, and with it these gifts you were part of:<\/p>.*<li>Bike/,
      ),
      subject: "Mochi: deleted “Birthday”",
      text: "A list was deleted, and with it these gifts you were part of:\n\n“Birthday”\n- Bike (your share: 33.33 %)\n",
    },
  ]);
});

test("a failed send is logged and does not stop the others", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const send = vi.fn().mockRejectedValueOnce(new Error("mailbox full")).mockResolvedValue(undefined);
  const pool = queue([
    { email: "a@example.test", list_title: "Birthday", item_name: "Bike", share: null },
    { email: "b@example.test", list_title: "Birthday", item_name: "Bike", share: null },
  ]);

  await sendNoticeMails(pool, send);

  expect(send).toHaveBeenCalledTimes(2);
  expect(log).toHaveBeenCalledWith("sending a notice e-mail failed:", "mailbox full");
  log.mockRestore();
});

test("sends nothing when the queue is empty", async () => {
  const send = vi.fn();
  await sendNoticeMails(queue([]), send);
  expect(send).not.toHaveBeenCalled();
});
