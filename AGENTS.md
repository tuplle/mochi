# Mochi — Agent Onboarding Brief

Read this first. It captures the product, every decision made so far, standing instructions, the artifacts already produced, and the known problems still to fix. Treat "Technology decisions" and "Product rules" as settled unless the user reopens them. Treat "Open questions" and "Known issues" as work that still needs a human decision or a fix.

---

## 1. What this is

Mochi is a solo hobby web app for sharing wishlists. It started from a family that coordinates gifts in an Excel sheet.

- A user creates a wishlist and shares it with other people.
- Other people can **reserve** an item. The **list owner can never see what is reserved**, so the surprise is kept.
- People with access to the list (not the owner) can see which items are reserved and can **join the gift** to split the cost.
- When the owner receives the gift, the item is **cleared** from the list.
- There is **no social network layer**: no following, no public profiles, no discovery. People are connected only through shared lists.
- Each user has an **activity feed** of events from lists shared with them.
- Web app, usable on many devices.

The user is also using this project to **learn Qwik**.

### About the user (how to work with them)

- Senior engineer: React and Angular professionally, Java/JPA, runs Kubernetes clusters at work, has built Postgres + pgpool HA setups, has run MySQL and Oracle in the past. Knows OIDC/OAuth well.
- Comfortable with SQL and infrastructure. Does **not** need hand-holding on those.
- **Not comfortable with CSS**, so prefer ready-made styled components over designing UI from scratch.
- Wants Qwik idioms taught/used (`routeLoader$`, `routeAction$`, `server$`) rather than React habits carried over.
- Wants the app **simple to use**, with few new concepts for end users.
- Dislikes paywalls on things users already "own" (number of lists, items).
- Based in the EU, so VAT, consumer law and GDPR apply.
- Prefers pragmatic solo-project choices over enterprise ceremony. Likes control and doesn't mind operational work.

---

## 2. Product rules

### 2.1 The central invariant (owner blindness)

The list owner must **never** be able to see, directly or indirectly:
- reservation status of their items,
- gift pools and their organizer/membership,
- contribution amounts or percentages,
- activity about reservations or pools.

This must hold in every channel: database rows, API responses, network tab, sorting/ordering, timestamps, counts, notifications, error messages, and any future push channel.

The owner **may** eventually see *who* chipped in (for the social aspect), but **never the cost division**. This is a product decision made by the user; how and when the owner learns this (e.g. after the gift is received) is not yet specified. See Open questions.

### 2.2 Item lifecycle

`available → reserved (pool auto-created) → [group forming] → purchased/received → cleared from list`

### 2.3 Reservation and gift-pool rules (decided)

1. Reserving an item **automatically creates a gift pool**; the reserver becomes the **organizer**.
2. The organizer chooses the join mode: **open** (others join by themselves) or **approval required** (others request, organizer approves/declines).
3. Organizer role is **transferable** to another pool member.
4. The organizer **cannot leave** the pool without first choosing another member to take over (forced transfer).
5. **Un-reserve is allowed.** When the last person leaves the pool, the item returns to available and can be reserved again.
6. Every pool member has a **contribution percentage**, so the cost division is explicit.
7. The owner cannot reserve or contribute on their own list. The backend must reject such calls regardless of what the UI shows, and the UI must not render those controls for the owner.
8. Do not let the owner's view differ in ordering, "last updated" timestamps, aggregate counts or error messages based on reservation activity.

### 2.4 Sharing and invitations

- Invitations by **shareable link** (v1 priority) and by **email** (later, lower priority).
- Each share link is its own `list_shares` row with a long, random, unguessable token. Owners must be able to **revoke** a link and generate a new one.
- A `can_reserve` flag exists on shares for future view-only links.
- Invite tokens need rate-limited lookup endpoints.

### 2.5 Activity feed (decided)

- **Not real-time.** No WebSocket/SSE server. Feed is a plain query on page load/navigation (Qwik `routeLoader$`).
- Optional light nudge: on tab focus or an infrequent poll while the tab is active, run a cheap "any activity since X?" check and show a "new activity, refresh" banner.
- The feed informs users of what happened while they were away. It must not nag them or drive engagement.
- Events carry a `visibility_scope` (`owner_safe` / `guest_only`); owners only ever receive `owner_safe` events.
- Empty-feed first-run state must be explained, or the feed hidden until the user belongs to a shared list.

### 2.6 Onboarding (decided approach)

The hard problem is **cold start** (the app has no value until a list is shared), not login UX.

1. **The shared link is the onboarding funnel.** A recipient can view the list (guest view) with **no login**. Auth is triggered contextually only when they try to act (e.g. reserve), and afterwards they return to the list with the action resumed. Validate the return-to URL against an allowlist of own domains (open-redirect risk).
2. **Owner first-run:** no tutorial modals. The empty state teaches (one clear "Add your first item" CTA); after 1-2 items, surface **Share** prominently.
3. **Minimal signup:** use only what OAuth provides (email, display name). No profile-completion step.
4. First-run feed state handled as in 2.5.

---

## 3. Technology decisions (settled)

| Area | Decision | Notes |
|---|---|---|
| Framework | **Qwik v2 + Qwik Router** | Learning target. Use Qwik v2 (next.qwik.dev) preferable to Qwik v1. Use the **Node adapter with Fastify**, not an edge adapter. |
| Database | **PostgreSQL** | Relational domain, transactional reservation races, native RLS. MongoDB rejected. |
| Query layer | **Drizzle ORM + Drizzle Kit** | Closer to SQL than Prisma, light runtime, RLS-friendly. Prisma rejected (user doesn't need Prisma Studio). |
| Auth | **OAuth / OIDC** | Validate `state`/PKCE; minimal scopes. |
| Deployment | **Containers**: self-managed Kubernetes or GKE/Cloud Run, managed Postgres with normal pooled connections | Edge rejected: no persistent TCP connections, pooling complications, no benefit for a hobby app. |
| UI | **Tailwind CSS 4 + daisyUI 5** (class-based components, no framework runtime) | The user is not comfortable with CSS. Flowbite Qwik was dropped: it targets Qwik v1 (`@builder.io/qwik`) and does not work with Qwik v2. The daisyUI skill lives in `.agents/skills/daisyui/` and must be used when writing markup. |
| Architecture | **One API/backend layer** with query-layer scoping **plus** Postgres RLS | Not separate services. |

---

## 4. Security rules (standing instructions)

Priority order for this app:

1. **Access control is the main risk, not authentication.**
   - Use UUIDs for anything shareable; never rely on guessable IDs.
   - Check the requester's relationship (owner / guest / none) server-side on every request (IDOR).
   - Enforce owner/guest separation **at the query layer**: owner queries must not `SELECT` reservation/pool/contribution columns at all. Do not fetch everything and filter in a serializer.
   - Postgres RLS is a **second layer**, not a substitute.
   - If any push channel is ever added, filter per subscriber.
2. **Side channels:** ordering, timestamps, counts, error messages (see 2.3 rule 8).
3. **Invite tokens:** long random tokens, revocable, rate-limited lookups, one `list_shares` row per link.
4. **OAuth:** `state`/PKCE, redirect allowlist, minimal scopes, store only what is needed.
5. **Money:** contributors see contribution details only for pools they belong to. **No real payment processing for gifts in v1**; contributions are bookkeeping ("marked as contributed"), which avoids PCI scope.
6. **Web hygiene:** parameterized queries (Drizzle), CSRF protection, rate limiting on auth and reservation endpoints, HTTPS, secure cookie flags, dependency scanning (the Qwik ecosystem is young).

### DB connection conventions

- Three roles (created by `docker/postgres/init/01-roles.sh`; in production by the platform): `mochi_admin` (bootstrap superuser, never used by the app), `mochi_owner` (owns the schema, runs migrations, **not** a superuser) and `app_user` (the app at runtime, no `SUPERUSER`/`BYPASSRLS`). The backend connects only as **`app_user`** (`DATABASE_URL`); `drizzle-kit migrate` uses `DATABASE_URL_MIGRATOR`.
- Tables use `ENABLE`, **not** `FORCE`, row level security. The `SECURITY DEFINER` helpers (owned by `mochi_owner`) rely on the owner's RLS exemption; this is what breaks policy recursion. `app_user` owns nothing, so RLS always applies to it. Never connect the app as `mochi_owner`.
- Every request-scoped transaction must set the identity first. Use the shared helper `withUserContext(db, userId | null, fn)` in `src/lib/db/context.ts`; it uses `set_config('app.current_user_id', $1, true)` (`SET LOCAL` cannot take a bind parameter) and validates the UUID.
- Anonymous requests have `current_app_user_id() = NULL` and RLS returns nothing. Public viewing goes through the narrow definer functions `guest_view_list_by_token` / `guest_view_items_by_token`, which return **no reservation data** (the owner holds their own links and could otherwise read reservations while logged out).
- Sign-up: generate the new user's UUID first and INSERT inside `withUserContext(db, newId, ...)`; the `users_insert` policy only allows `id = current_app_user_id()` on the free plan. Log-in finds the account with `find_user_id_by_oauth(provider, subject)`.
- Joining a link: `accept_share_token(token)` (logged-in only). `mark_item_received(item)` is the owner's only path that touches reservations.
- `app_user` has no `UPDATE` on `users.plan`/`email`/OAuth columns and only `SELECT` on `subscriptions`. New tables get **no** privileges for `app_user` until a migration grants them explicitly.
- Do not commit real passwords; `.env` is git-ignored, `.env.example` documents the variables.
- Local database: `pnpm db:up` / `db:down` / `db:reset` (podman compose; needs `systemctl --user start podman.socket`). RLS tests: `pnpm test.rls` (wipes and re-migrates `mochi_test`).

---

## 5. Data model

Tables (all UUID primary keys):

- `users`: email, display_name, oauth_provider + oauth_subject (unique together), plan (`free`/`supporter`), plan_renews_at.
- `lists`: owner_id, title, description.
- `list_items`: list_id, name, description, url, image_url, price, priority, is_cleared, cleared_at.
- `list_shares`: list_id, token (unique), user_id (nullable until claimed), invited_email, status (`pending`/`accepted`/`revoked`), can_reserve, accepted_at, revoked_at. Unique (list_id, user_id).
- `reservations`: item_id, reserved_by, status (`active`/`cancelled`/`fulfilled`), cancelled_at. **Partial unique index: one `active` reservation per item.**
- `gift_pools`: reservation_id (unique), organizer_id (`ON DELETE RESTRICT`), join_mode (`open`/`approval_required`).
- `join_requests`: pool_id, user_id, status (`pending`/`approved`/`declined`). Unique (pool_id, user_id).
- `gift_contributions`: pool_id, contributor_id, share_percentage (CHECK 0 < x <= 100), status (`pending`/`confirmed`). Unique (pool_id, contributor_id).
- `activity_events`: list_id, actor_id, item_id, event_type, visibility_scope, metadata (jsonb).

Rules **not** expressible as DB constraints:
- Sum of `share_percentage` per pool <= 100: **enforced by a trigger** (pool row locked, so concurrent inserts cannot both pass).
- The list owner can never be a guest of their own list: **trigger** on `list_shares`.
- Organizer transfer only to a current pool member: **RLS `WITH CHECK`**. "Organizer cannot leave without transferring" is still an application rule.
- Cascade cleanup when the last member leaves (pool removed, reservation cancelled): application transaction (not implemented yet).

Planned account deletion (GDPR erasure) should be a deliberate backend routine, not an ad-hoc RLS-gated delete.

---

## 6. Monetization and EU compliance

### Decided
- The app is **free**, with a **single paid tier** that unlocks everything additive, billed **yearly at a low price**.
- **No resource limits** on lists, items or contacts.
- Never limit or charge anything that affects *other people on a list* (reserving, joining pools, contributing). Gate only owner convenience.
- Candidate paid features: themes, item images/attachments, list templates, reminders, item priority/ranking, print/PDF export, archive of past years, email invites (link sharing stays free).
- **Sequence:** ship the free product first; add billing later once real usage shows what people want. The schema already has `users.plan` and `subscriptions` to accommodate it.

### EU obligations
- **GDPR applies from the first free user:** privacy policy, legal basis, data export and deletion; design deletion to cascade cleanly through lists, reservations, contributions.
- **Before taking payments:**
  - VAT at the customer's country rate (OSS scheme); use Stripe Tax and verify current capabilities.
  - 14-day withdrawal right: collect explicit consent to immediate service start and acknowledgment of losing withdrawal rights at checkout (a real consent step, not just ToS text).
  - VAT-compliant invoices.
  - Business registration (sole trader/freelancer, country-specific); consult a local accountant before the first payment.
- Stripe webhooks: verify signatures and handle events idempotently. Webhook writes to `subscriptions` should use a separate trusted DB role, not `app_user`.

---

## 7. Where things live

| Path | Purpose |
|---|---|
| `drizzle/schema.ts` | Drizzle tables, enums, indexes (source of truth). |
| `drizzle/relations.ts` | Relations via Drizzle v1 `defineRelations`. |
| `drizzle/migrations/*_init` | Generated table migration. |
| `drizzle/migrations/*_rls_policies` | Custom: helpers, RLS policies, triggers, access functions, grants. |
| `drizzle/migrations/*_user_visibility` | Custom: `users` policies, `user_public_profiles` view, OAuth lookup. |
| `docker-compose.yml`, `docker/postgres/init/` | Local PostgreSQL 18 and role bootstrap. |
| `src/lib/db/` | `createDb`, `withUserContext`. |
| `tests/rls/` | Integration tests for the five roles and the owner-blindness invariant. |

Workflow: edit `schema.ts`, `pnpm drizzle:generate`; for SQL Drizzle cannot generate use `drizzle-kit generate --custom --name=...`. Migrations are applied with `pnpm drizzle:migrate`.

### User-visibility rule (decided)
A user sees their own full profile row. For anyone connected through a shared list (owner/guest, or co-guests) they see **only `display_name`**: never email, OAuth identifiers or plan data. UI that names other users must read from `user_public_profiles`, not `users`.

---

## 8. Known issues

Fixed and covered by `tests/rls` (policy recursion, pool visibility, `user_public_profiles`, anonymous token path, owner "received" flow, Drizzle one-to-one relation, open `users_insert`). Still open:

1. **Account deletion vs `gift_pools.organizer_id ON DELETE RESTRICT`.** Deleting a user who organizes a pool is blocked. The erasure routine must transfer or dissolve pools first.
2. **Pool lifecycle is only partly in the database.** Join/transfer rules are RLS; "organizer cannot leave without transferring", "last member leaves -> reservation cancelled" and percentage rebalancing are not implemented.
3. **Link tokens:** a link row (no `invited_email`) is reusable and each acceptor gets their own membership row; an email invite row is single-use. Rate limiting of the token functions is the application's job.
4. **Helper functions are callable by `app_user`** (policies need that). They only reveal facts about the caller or about pools the caller is a guest of; keep UUIDs unguessable.
5. Leaving a list (guest deletes their own share) is not implemented; only the owner can delete share rows.

---

## 9. Open questions (need the user's decision)

- What exactly does the owner learn about contributors, and when? (Who contributed, never the split, but timing and presentation are unspecified.)
- Does the organizer automatically get a contribution row, and with what initial percentage (e.g. 100%)? How are percentages rebalanced when members join or leave?
- Should non-members of a pool see its percentages, or only its member names?
- Exact paid-tier feature list and price (deferred until after the free launch).
- Email-invite design (deferred).
- Whether view-only share links are needed.
- Business-registration specifics for monetization (accountant).

---

## 10. Next steps

1. Design the Qwik route and API structure (pages, `routeLoader$`/`routeAction$`/endpoints), keeping separate owner and guest view queries from the start; read through `withUserContext` only.
2. Implement OAuth login with contextual sign-in and return-to allowlist (see "Sign-up" in section 4).
3. Build the empty-state-driven owner onboarding and the feed with focus-based refresh banner.
4. Implement the pool lifecycle (leave, last member leaves, rebalance) and the open points in sections 8 and 9.
5. Write the privacy policy and the account export/deletion routine before the first real user.
