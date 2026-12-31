# Mochi

Wishlists without spoilers. A list owner shares a list; guests reserve gifts and split the cost, and the owner never
sees what was reserved. See `AGENTS.md` for the product rules, decisions and conventions.

Stack: Qwik v2 + Qwik Router (Fastify), PostgreSQL 18 + Drizzle, Better Auth, Tailwind 4 + daisyUI 5.

Status: in development, not deployed yet.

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

Google and GitHub buttons appear once their client id and secret are set. A signed-in user can add a passkey on the
account page; `SESSION_DAYS` sets after how many days without use a session ends (1 by default).

## Scripts

| Script                                                        | What it does                                                            |
| ------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `pnpm dev` / `pnpm build` / `pnpm serve`                      | Dev server / production build / run the built Fastify server            |
| `pnpm lint`, `pnpm build.types`                               | ESLint, TypeScript                                                      |
| `pnpm i18n:compile`                                           | Generate `src/paraglide` from `messages/` (dev and build do it too)     |
| `pnpm test.unit`                                              | Unit tests (no database)                                                |
| `pnpm test.integration`                                       | RLS, Better Auth and service tests against `mochi_test` (wipes it)      |
| `pnpm build && pnpm test.e2e`                                 | HTTP end-to-end test against the built server                           |
| `pnpm build && pnpm test.ui`                                  | Browser tests; once: `pnpm exec playwright install chromium firefox`    |
| `pnpm test.coverage`                                          | All tests with coverage of `src/lib`                                    |
| `pnpm test.mutation`                                          | Mutation tests of the modules with unit tests (Stryker, under a minute) |
| `pnpm test.mutation.db`                                       | Mutation tests of the services; needs the database and `flock`          |
| `pnpm db:up` / `db:down` / `db:reset` / `db:logs`             | Local database                                                          |
| `pnpm drizzle:generate` / `drizzle:migrate` / `drizzle:check` | Migrations (custom SQL: `drizzle-kit generate --custom --name=...`)     |

## Containers

```shell
docker build -t mochi .                              # the app, listens on PORT (3000)
docker build --target migrate -t mochi-migrate .     # one-off job: applies the migrations
```

Both read their configuration from the environment (see `.env.example`). The app does not start without `DATABASE_URL`,
`DATABASE_URL_AUTH`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` and the two `MAILTRAP_*` sender settings. The `mochi_*`
database roles must exist before the first migration (`docker/postgres/init/01-roles.sh`). Behind a proxy set `ORIGIN`
and `CLIENT_IP_HEADER`.

## Operating

There is no admin interface. Erasing an account on request, signing people out and dealing with abuse are described in
[docs/operations.md](docs/operations.md).

## Code analysis

CI sends the code and its test coverage to [SonarQube Cloud](https://sonarcloud.io) on every push to `main` and on pull
requests from branches of this repository (not from forks or Dependabot). No token is stored: the job signs in with
GitHub's identity token. Settings are in `sonar-project.properties`.

One-time setup on sonarcloud.io:

1. Sign in with GitHub and import the repository. The organization and project key must match
   `sonar-project.properties`.
2. In the project, **Administration > Analysis Method**: turn off Automatic Analysis, or the CI analysis fails.
3. In the organization, **Administration > Organization settings > Analysis**: enable secretless analysis for GitHub
   Actions.

## Contributing

Bug reports and ideas are welcome as issues. Please open an issue before sending a pull request.

## Security

See [SECURITY.md](SECURITY.md). Report vulnerabilities privately, not as issues.

## License

Copyright (C) 2026 tuplle

Mochi is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public
License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later
version (`AGPL-3.0-or-later`). It is distributed without any warranty. See [LICENSE.txt](LICENSE.txt).

`.agents/skills/daisyui/SKILL.md` is third-party content from [daisyui.com](https://daisyui.com/SKILL.md)
(daisyUI, MIT license).
