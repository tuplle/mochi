import { MailtrapClient } from "mailtrap";
import { expect, test, vi } from "vitest";
import { createMailSender } from "./mail";

vi.mock("mailtrap", () => ({
  MailtrapClient: vi.fn(
    class {
      send = () => Promise.resolve({ success: true });
    },
  ),
}));

const send = (values: Record<string, string>) =>
  createMailSender({ get: (k) => values[k] })({ to: "nina@example.test", subject: "s", text: "t" });
const credentials = { MAILTRAP_API_TOKEN: "tok", MAILTRAP_FROM_EMAIL: "hello@mochi.test" };

test("builds the Mailtrap client, switching to the sandbox only when one is named", async () => {
  await send(credentials);
  await send({ ...credentials, MAILTRAP_SANDBOX_ID: "42" });
  expect(vi.mocked(MailtrapClient).mock.calls).toEqual([
    [{ token: "tok", userAgent: "mochi/1.0" }],
    [{ token: "tok", userAgent: "mochi/1.0", sandbox: true, sandboxId: 42 }],
  ]);
});
