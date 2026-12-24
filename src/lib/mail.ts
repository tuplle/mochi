import { MailtrapClient } from "mailtrap";

/** Minimal view of an environment: Qwik's `requestEvent.env` and a wrapper over `process.env` both fit. */
export interface EnvGetter {
  get(key: string): string | undefined;
}

export const processEnv: EnvGetter = { get: (key) => process.env[key] };

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export type MailSender = (message: MailMessage) => Promise<void>;

/** The part of `MailtrapClient` we use; lets tests inject a fake. */
export interface MailClient {
  send(mail: {
    from: { email: string; name?: string };
    to: { email: string }[];
    subject: string;
    text: string;
    html?: string;
    category?: string;
  }): Promise<{ success: boolean; message_ids?: string[]; errors?: string[] }>;
}

export interface MailClientConfig {
  token: string;
  /** Email Testing sandbox: the message goes to that inbox instead of the recipient. */
  sandboxId?: number;
}

const defaultClientFactory = ({ token, sandboxId }: MailClientConfig): MailClient =>
  new MailtrapClient({
    token,
    userAgent: "mochi/1.0",
    ...(sandboxId ? { sandbox: true, sandboxId } : {}),
  });

/**
 * Sends e-mail through the Mailtrap SDK.
 *
 * Environment:
 *   MAILTRAP_API_TOKEN    API token with access to the sending domain (Mailtrap > Settings > API Tokens)
 *   MAILTRAP_FROM_EMAIL   sender on a VERIFIED sending domain (the demo domain hello@demomailtrap.co
 *                         delivers only to the address of the Mailtrap account owner)
 *   MAILTRAP_SANDBOX_ID   optional: send to an Email Testing sandbox instead of real recipients
 *
 * Without a token the message is only logged, and only with NODE_ENV=development
 * (so a local setup works without any account). Anywhere else a missing token is
 * an error: sign-in links must never end up in the logs.
 *
 * Sent messages can be inspected at https://mailtrap.io/sending/email_logs
 */
export function createMailSender(
  env: EnvGetter = processEnv,
  clientFactory: (config: MailClientConfig) => MailClient = defaultClientFactory,
): MailSender {
  let client: MailClient | undefined;

  return async (message) => {
    const token = env.get("MAILTRAP_API_TOKEN");
    const from = env.get("MAILTRAP_FROM_EMAIL");

    if (!token || !from) {
      // only the dev server: a server started without NODE_ENV must not print sign-in links
      if (env.get("NODE_ENV") !== "development") {
        throw new Error("MAILTRAP_API_TOKEN and MAILTRAP_FROM_EMAIL must be set");
      }
      console.info(`[mail:dev] to=${message.to} subject=${message.subject}\n${message.text}`);
      return;
    }

    const sandboxId = Number(env.get("MAILTRAP_SANDBOX_ID")) || undefined;
    client ??= clientFactory({ token, sandboxId });

    try {
      const result = await client.send({
        from: { email: from, name: "Mochi" },
        to: [{ email: message.to }],
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
        category: "auth",
      });
      if (!result.success) throw new Error((result.errors ?? []).join("; ") || "unknown error");
    } catch (error) {
      // Never include the mail or the token in the error: the body contains a sign-in link.
      // eslint-disable-next-line preserve-caught-error -- the cause may carry the mail, and so the sign-in link
      throw new Error(`Mailtrap could not send the e-mail: ${(error as Error).message}`);
    }
  };
}
