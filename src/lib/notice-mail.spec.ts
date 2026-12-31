import type { Pool } from "pg";
import { expect, test, vi } from "vitest";
import type { MailMessage } from "./mail";
import { sendNoticeMails } from "./notice-mail";

type Row = { email: string; list_title: string; item_name: string; share: string | null; locale?: string | null };
const queue = (rows: Row[]) =>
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
        "“Birthday”\n- Bike (your share: 33.34%)\n- Book (your share: 50%)\n\n" +
        "“Wedding”\n- Vase (no share set)\n",
    },
    {
      to: "b@example.test",
      html: expect.stringMatching(
        />A list was deleted<\/h1><p[^>]*>A list was deleted, and with it these gifts you were part of:<\/p>.*<li>Bike/,
      ),
      subject: "Mochi: deleted “Birthday”",
      text: "A list was deleted, and with it these gifts you were part of:\n\n“Birthday”\n- Bike (your share: 33.33%)\n",
    },
  ]);
});

test("writes to each person in the language of their account", async () => {
  const sent: MailMessage[] = [];
  const gift = { list_title: "Oslava", item_name: "Bicykel", share: "33.34" };
  const pool = queue([
    { email: "sk@example.test", ...gift, locale: "sk" },
    { email: "en@example.test", ...gift, locale: "en" },
    { email: "none@example.test", ...gift, locale: null },
  ]);

  await sendNoticeMails(pool, async (m) => void sent.push(m));

  const [slovak, english, unknown] = sent;
  expect(slovak.subject).toBe("Mochi: zmazaný zoznam „Oslava“");
  expect(slovak.text).toContain("- Bicykel (tvoj podiel: 33,34\u00a0%)");
  expect(slovak.html).toContain('<html lang="sk">');
  expect(slovak.html).toContain(">Zoznam je zmazaný</h1>");
  expect(slovak.text).toContain("Zoznam je zmazaný a s ním aj tieto darčeky");
  for (const mail of [english, unknown]) {
    expect(mail.subject).toBe("Mochi: deleted “Oslava”");
    expect(mail.text).toContain("- Bicykel (your share: 33.34%)");
    expect(mail.html).toContain('<html lang="en">');
  }
});

test("names several deleted lists in the plural", async () => {
  const sent: MailMessage[] = [];
  const gift = { email: "sk@example.test", item_name: "Váza", share: null, locale: "sk" };
  await sendNoticeMails(queue([{ ...gift, list_title: "A" }, { ...gift, list_title: "B" }]), async (m) =>
    void sent.push(m),
  );
  expect(sent[0].subject).toBe("Mochi: zmazané zoznamy „A“, „B“");
  expect(sent[0].text).toContain("- Váza (bez určeného podielu)");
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
