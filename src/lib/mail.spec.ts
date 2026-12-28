import { MailtrapClient } from "mailtrap";
import { afterEach, expect, test, vi } from "vitest";
import { createMailSender, type EnvGetter, type MailClient, type MailClientConfig } from "./mail";

const env = (values: Record<string, string>): EnvGetter => ({ get: (k) => values[k] });
const message = {
  to: "nina@example.test",
  subject: "Your link",
  text: "https://app.test/magic?token=secret-token-123",
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("the real SDK can be imported as an ES module and constructed", () => {
  expect(typeof MailtrapClient).toBe("function");
  expect(new MailtrapClient({ token: "not-a-real-token" })).toBeInstanceOf(MailtrapClient);
});

test("without credentials the message is only logged, in development", async () => {
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const factory = vi.fn();
  await createMailSender(env({ NODE_ENV: "development" }), factory)(message);
  expect(factory).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledWith(expect.stringContaining("[mail:dev] to=nina@example.test"));
});

// a server started without NODE_ENV must not print sign-in links
test.each([{}, { NODE_ENV: "production" }])(
  "elsewhere missing credentials are an error and nothing is logged: %o",
  async (values) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await expect(createMailSender(env(values as Record<string, string>), vi.fn())(message)).rejects.toThrow(
      /must be set/,
    );
    expect(info).not.toHaveBeenCalled();
  },
);

test("sends through the client with sender, recipient and category", async () => {
  const send = vi.fn().mockResolvedValue({ success: true, message_ids: ["m1"] });
  const factory = vi.fn<(config: MailClientConfig) => MailClient>(() => ({ send }));
  const sender = createMailSender(env({ MAILTRAP_API_TOKEN: "tok", MAILTRAP_FROM_EMAIL: "hello@mochi.test" }), factory);

  await sender(message);
  await sender(message);

  expect(factory).toHaveBeenCalledTimes(1); // one client, reused
  expect(factory).toHaveBeenCalledWith({ token: "tok", sandboxId: undefined });
  expect(send).toHaveBeenCalledWith({
    from: { email: "hello@mochi.test", name: "Mochi" },
    to: [{ email: "nina@example.test" }],
    subject: "Your link",
    text: message.text,
    category: "auth",
  });
});

test("MAILTRAP_SANDBOX_ID switches the client to the Email Testing sandbox", async () => {
  const factory = vi.fn<(config: MailClientConfig) => MailClient>(() => ({
    send: vi.fn().mockResolvedValue({ success: true }),
  }));
  await createMailSender(
    env({ MAILTRAP_API_TOKEN: "tok", MAILTRAP_FROM_EMAIL: "hello@mochi.test", MAILTRAP_SANDBOX_ID: "4242" }),
    factory,
  )(message);
  expect(factory).toHaveBeenCalledWith({ token: "tok", sandboxId: 4242 });
});

test("a failure never leaks the token or the sign-in link", async () => {
  const send = vi.fn().mockRejectedValue(new Error("Unauthorized"));
  const sender = createMailSender(
    env({ MAILTRAP_API_TOKEN: "super-secret-api-token", MAILTRAP_FROM_EMAIL: "hello@mochi.test" }),
    () => ({ send }),
  );
  const error = await sender(message).catch((e: Error) => e);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toBe("Mailtrap could not send the e-mail: Unauthorized");
  expect((error as Error).message).not.toMatch(/super-secret-api-token|secret-token-123/);

  const rejected = createMailSender(env({ MAILTRAP_API_TOKEN: "t", MAILTRAP_FROM_EMAIL: "a@b.test" }), () => ({
    send: vi.fn().mockResolvedValue({ success: false, errors: ["domain not verified"] }),
  }));
  await expect(rejected(message)).rejects.toThrow("domain not verified");
});

const credentials = { MAILTRAP_API_TOKEN: "tok", MAILTRAP_FROM_EMAIL: "hello@mochi.test" };

test("reads the process environment unless told otherwise", async () => {
  vi.stubEnv("MAILTRAP_API_TOKEN", "");
  vi.stubEnv("NODE_ENV", "development");
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  await createMailSender()(message);
  expect(info).toHaveBeenCalledOnce();
});

test.each(Object.keys(credentials))("one missing credential is enough to send nothing: %s", async (key) => {
  const factory = vi.fn();
  await expect(createMailSender(env({ ...credentials, [key]: "" }), factory)(message)).rejects.toThrow(/must be set/);
  expect(factory).not.toHaveBeenCalled();
});

test("sends the HTML version when there is one", async () => {
  const send = vi.fn().mockResolvedValue({ success: true });
  await createMailSender(env(credentials), () => ({ send }))({ ...message, html: "<p>hi</p>" });
  expect(send.mock.calls[0][0]).toMatchObject({ html: "<p>hi</p>" });
});

test("says why Mailtrap refused", async () => {
  const refused = (result: { success: boolean; errors?: string[] }) =>
    createMailSender(env(credentials), () => ({ send: vi.fn().mockResolvedValue(result) }))(message);
  await expect(refused({ success: false, errors: ["bad sender", "too many"] })).rejects.toThrow(
    "Mailtrap could not send the e-mail: bad sender; too many",
  );
  await expect(refused({ success: false })).rejects.toThrow("Mailtrap could not send the e-mail: unknown error");
});
