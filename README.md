# Mochi

Wishlists without spoilers. A list owner shares a list; guests reserve gifts and split the cost, and the owner never
sees what was reserved. See `AGENTS.md` for the product rules, decisions and conventions.

Stack: Qwik v2 + Qwik Router (Fastify), PostgreSQL 18 + Drizzle, Better Auth, Tailwind 4 + daisyUI 5.

## Setup

```shell
pnpm install
cp .env.example .env          # then replace the values (see the comments inside)
systemctl --user start podman.socket
pnpm db:up                    # PostgreSQL 18 in podman, creates the mochi_* roles
pnpm drizzle:migrate          # as mochi_owner
pnpm dev                      # http://localhost:5173
```

E-mail in development:

- Without `MAILTRAP_API_TOKEN` the sign-in link is only printed in the dev server log.
- Recommended: set `MAILTRAP_API_TOKEN`, `MAILTRAP_FROM_EMAIL=hello@example.com` and
  `MAILTRAP_SANDBOX_ID=<your Email Testing inbox id>`. Messages then land in that Mailtrap sandbox inbox and never reach
  a real mailbox (`https://mailtrap.io/inboxes`).
- Real delivery (no `MAILTRAP_SANDBOX_ID`) needs a verified sending domain; sent messages show up at
  `https://mailtrap.io/sending/email_logs`.

Google and GitHub buttons appear once their client id and secret are set.

## Scripts

| Script                                                        | What it does                                                        |
|---------------------------------------------------------------|---------------------------------------------------------------------|
| `pnpm dev` / `pnpm build` / `pnpm serve`                      | Dev server / production build / run the built Fastify server        |
| `pnpm lint`, `pnpm build.types`                               | ESLint, TypeScript                                                  |
| `pnpm test.unit`                                              | Unit tests (no database)                                            |
| `pnpm test.integration`                                       | RLS, Better Auth and service tests against `mochi_test` (wipes it)  |
| `pnpm build && pnpm test.e2e`                                 | HTTP end-to-end test against the built server                       |
| `pnpm db:up` / `db:down` / `db:reset` / `db:logs`             | Local database                                                      |
| `pnpm drizzle:generate` / `drizzle:migrate` / `drizzle:check` | Migrations (custom SQL: `drizzle-kit generate --custom --name=...`) |
