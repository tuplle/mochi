# Mochi — Project brief

Read this first. It captures the product, every decision made so far, standing instructions, the artifacts already produced, and the known problems still to fix. Treat "Technology decisions" and "Product rules" as settled unless the maintainer reopens them. Treat "Open questions" and "Known issues" as work that still needs a human decision or a fix.

---

## 1. What this is

Mochi is a web app for sharing wishlists and coordinating gifts without spoiling the surprise.

- A user creates a wishlist and shares it with other people.
- Other people can **reserve** an item. The **list owner can never see what is reserved**, so the surprise is kept.
- People with access to the list (not the owner) can see which items are reserved and can **join the gift** to split the cost.
- When the owner receives the gift, the item is **cleared** from the list.
- There is **no social network layer**: no following, no public profiles, no discovery. People are connected only through shared lists.
- Each user has an **activity feed** of events from lists shared with them.
- Web app, usable on many devices.

### Working conventions

- Use ready-made daisyUI components instead of custom CSS.
- Look: theme `mochi` in `src/global.css` (the only one; markup uses semantic colours, hex only in the theme, in SVG art and in the e-mails), definition in `DESIGN.md`. Text at least 16px (meta 14px), secondary text `text-neutral`. Buttons: `btn-primary` for the one main action, `btn-soft btn-primary`, `btn-ghost`, `btn-error` / `btn-ghost text-error`; never a bare `btn` (it melts into the canvas), never `btn-sm` / `btn-xs` (touch targets).
- The mascot has no hands and no bow (gender neutral). On owner pages neither its pose nor anything else may depend on hidden data, and their text must not contain "reserved", "organiz", "Join this gift", "Leave this list" or a percentage, nor in Slovak "rezerv", "organiz", "Pridať sa k darčeku" or "Opustiť zoznam" (`tests/e2e/smoke.mjs` checks; this includes meta tags).
- Use Qwik idioms (`routeLoader$`, `routeAction$`, `server$`), not React habits.
- Every text a person reads is in English and Slovak: `messages/{en,sk}.json` (keys `area_element_action`, plurals as inlang variants), read through `m` of `~/lib/i18n/m`, never from `~/paraglide/*`. Never decide anything by comparing translated texts: a server answer may be in another language than the page (switched in another tab), so return a flag. No `m.*()` at module level (the language belongs to the request): a constant with texts is a function, a static `head` is a function. `sync$` cannot import, so its texts come in `data-*` attributes. Numbers, days and other people's names go through `~/lib/i18n/format` and `format-day`. Long legal text is two components (`privacy-en.tsx`, `privacy-sk.tsx`), changed together.
- Slovak: informal "ty"; no past tense and no gendered adjective about a person; names and titles stay in the nominative ("Zoznam: {name}"). Terms: zoznam prianí, prianie, darček, spoločný darček, rezervovať, organizátor, podiel, odkaz.
- Keep the app simple for end users: few new concepts.
- The app is free; a paid tier and payments are out of scope.
- Prefer pragmatic choices over enterprise ceremony.
- The service targets the EU: GDPR and consumer law apply.
- Keep personal information about maintainers out of tracked files.

---

## 2. Product rules

### 2.1 The central invariant (owner blindness)

The list owner must **never** be able to see, directly or indirectly:
- reservation status of their items,
- gift pools and their organizer/membership,
- contribution amounts or percentages,
- activity about reservations or pools.

This must hold in every channel: database rows, API responses, network tab, sorting/ordering, timestamps, counts, notifications, error messages, and any future push channel.

The owner learns **who** chipped in (names only, for the social aspect), but **never the cost division or when**: only when the owner marks the item as received, as `metadata.contributors` of the owner-safe `item_received` event (names sorted alphabetically; `metadata.contributorIds` in the same order exists for account erasure only and is never sent to the owner). There is deliberately no "gifted" gate: an owner who marks an item received early to peek loses the item from the list for good, which is the agreed price.

Accepted limit: with an equal split the owner can estimate what each person paid (price of their own wish / number of names). The app never shows it.

Accepted limit: link sharing cannot stop an owner from opening their own link with a second e-mail address and joining as a guest. The owner sees the names of the people on the list, so family members can notice an unknown one.

### 2.2 Item lifecycle

`available → reserved (pool auto-created) → [group forming] → purchased/received → cleared from list`

### 2.3 Reservation and gift-pool rules (decided)

1. Reserving an item **automatically creates a gift pool**; the reserver becomes the **organizer**.
2. The organizer chooses the join mode: **open** (others join by themselves) or **approval required** (others request, organizer approves/declines).
3. Organizer role is **transferable** to another pool member.
4. The organizer **cannot leave** the pool without first choosing another member to take over (forced transfer). Leaving is `leave_pool(pool)` / `leave_list(list)`; a sole organizer leaving dissolves the pool and frees the item.
5. **Un-reserve is allowed.** When the last person leaves the pool, the item returns to available and can be reserved again.
6. Every pool member has a **contribution percentage**, so the cost division is explicit. The split is **always equal** and nobody sets it by hand: n members get `trunc(100/n, 2)` and the **organizer takes the remainder** (3 members: 33.33 + 33.33 + 33.34). It is recalculated when somebody joins or leaves and when the organizer changes.
   - Pool members see every member's percent and what it is of the wish price, also under "Finished gifts". The amount is not stored: `poolAmounts` rounds everybody down to cents and the organizer pays the rest, so the amounts add up to the price. No price, no amount.
   - `split_mode = 'manual'` (hand-set shares) is switched off: `mochi_app` may not write `share_percentage` or `split_mode`. Column and triggers stay so that it can come back.
   - Guests outside the pool see the pool and its join mode, **not** its members or shares.
   - A received gift is history: nobody joins or leaves its pool, and its members keep seeing each other's names and shares ("Finished gifts"), also after one of them leaves the list. The owner can neither edit nor delete its wish (RLS on `list_items`).
7. The owner cannot reserve or contribute on their own list. The backend must reject such calls regardless of what the UI shows, and the UI must not render those controls for the owner.
8. Do not let the owner's view differ in ordering, "last updated" timestamps, aggregate counts or error messages based on reservation activity.

### 2.4 Sharing and invitations

- Invitations by **shareable link** (v1 priority) and by **email** (later, lower priority; mail goes out through Mailtrap).
- A link row is **reusable**: every person who accepts it gets their own membership row. An e-mail invitation is **targeted**: only a signed-in user whose verified e-mail equals `invited_email` can accept it, once.
- Each share link is its own `list_shares` row with a long, random, unguessable token. Owners must be able to **revoke** a link and generate a new one.
- The owner sees who joined (names only) and can **remove** a person: their share row stays as `revoked`, so no link lets them back in. Their organizer role moves to the earliest other member; a gift they held alone is freed. Removing says nothing about reservations.
- E-mail invitations are built (owner list page). At most 20 e-mails per owner in 24 hours, counted by `invite_by_email` (`users.invites_at`, any 24 hours); inviting an address again resends the same link. The owner is never told whether an address belongs to somebody on the list. The link in the e-mail comes from `BETTER_AUTH_URL`, never from the request's Host header. An accepted invitation link still redirects its own user to the list.
- Sign-in e-mails are capped in `sendMagicLink`: 5 per address in 15 minutes and 100 per hour for the whole app, on top of Better Auth's per-client limit. A refused one looks sent to the visitor. A flood can use up the app's cap for an hour (accepted until it happens).
- A `can_reserve` flag exists on shares; there is no UI for view-only links in v1.
- Invite tokens need rate-limited lookup endpoints.

### 2.5 Activity feed (decided)

- **Not real-time.** No WebSocket/SSE server. Feed is a plain query on page load/navigation (Qwik `routeLoader$`).
- Optional light nudge: on tab focus or an infrequent poll while the tab is active, run a cheap "any activity since X?" check and show a "new activity, refresh" banner.
- The feed informs users of what happened while they were away. It must not nag them or drive engagement.
- Events carry a `visibility_scope` (`owner_safe` / `guest_only`); owners only ever receive `owner_safe` events.
- Built at `/activity/` (last 50, by day in the server's time zone). Own actions are left out, so on their own list an owner only sees people joining and leaving. Every list guest learns that a wish was reserved or is free again, **never by whom**; who joined or left a gift is told to the members of that pool only (`metadata.poolId`). Events are written by database functions and triggers only.
- Personal `notices` (join request and its answer, a reserved wish changed (name, price or link) or removed, a list deleted) are in the same feed. They are not tied to the list, are read by their recipient only for 30 days, and `list_deleted` is also e-mailed.
- Empty-feed first-run state must be explained, or the feed hidden until the user belongs to a shared list.

### 2.6 Onboarding (decided approach)

The hard problem is **cold start** (the app has no value until a list is shared), not login UX.

1. **The shared link is the onboarding funnel.** A recipient sees **with no login** what the list is (title, description, date, owner's name) and **how many** wishes it has, never which; the wishes are shown after joining, so whoever sees them is on the owner's list of people. Auth is triggered only when they ask to join, and afterwards they return with the join resumed. Validate the return-to URL against an allowlist of own domains (open-redirect risk). The only action a signed-out visitor has is joining: "Sign in to join" is a POST that keeps the token in the `mochi_join` cookie for 30 minutes, and `onGet` of `/join/<token>/` then joins and redirects to the list. A link alone never joins anybody (it would show their name to whoever sent it). Somebody who has already joined is redirected from the link to the list. In another browser the Join button is left to click.
2. **Owner first-run:** no tutorial modals. The empty state teaches (one clear "Add your first item" CTA); after 1-2 items, surface **Share** prominently.
3. **Minimal signup:** use only what OAuth provides (email, display name). No profile-completion step.
4. First-run feed state handled as in 2.5.

---

## 3. Technology decisions (settled)

| Area | Decision | Notes |
|---|---|---|
| Framework | **Qwik v2 + Qwik Router** | Use Qwik v2 (next.qwik.dev) preferable to Qwik v1. Use the **Node adapter with Fastify**, not an edge adapter. |
| Database | **PostgreSQL** | Relational domain, transactional reservation races, native RLS. MongoDB rejected. |
| Query layer | **Drizzle ORM + Drizzle Kit** | Closer to SQL than Prisma, light runtime, RLS-friendly. Prisma rejected (Prisma Studio is not needed). |
| Auth | **Better Auth** (Google, GitHub, e-mail magic link via Mailtrap; passkeys for an existing account) | Sessions in the DB. No Qwik integration exists, so `src/routes/api/auth/[...all]` and `plugin@auth.ts` are a thin hand-written wrapper. Same verified e-mail from another provider links to the existing user. |
| Deployment | **Containers**: self-managed Kubernetes or GKE/Cloud Run, managed Postgres with normal pooled connections | Edge rejected: no persistent TCP connections, pooling complications, no benefit for a hobby app. |
| Languages | **English and Slovak**, Paraglide JS (3.5.1) | Account choice -> `locale` cookie (set only by a choice, 52 weeks) -> `Accept-Language` -> English; addresses do not change. `plugin.ts` sets it for every request (`ev.locale` + `withLocale`), `plugin@locale.ts` then applies the account's. The footer switcher is a plain form to `/language/`. E-mails use the request's language; the deleted-list notice uses the recipient's `users.locale`. Database messages are translated in `DB_MESSAGES` (`wishlist.ts`); one without a text is shown as a general error. Accepted: the browser's own validation bubbles follow the browser, link previews are English for crawlers, the static `404.html` (direct request only) is English. |
| UI | **Tailwind CSS 4 + daisyUI 5** (class-based components, no framework runtime) | Flowbite Qwik was dropped: it targets Qwik v1 (`@builder.io/qwik`) and does not work with Qwik v2. The daisyUI skill lives in `.agents/skills/daisyui/` and must be used when writing markup. |
| Addresses | App: `https://app.mochi.gift`; presentation site: `https://mochi.gift` | The site on `mochi.gift` describes Mochi and links to the app; it is not built yet. |
| JavaScript | **Required** in the browser | The app does not support or test use without JavaScript. |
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
4. **Auth:** Better Auth does state/PKCE, the Origin check and the `callbackURL` allowlist; `advanced.disableOriginCheck: false` is set explicitly because Better Auth silently skips both checks when `NODE_ENV=test`. Only verified e-mails create users; provider tokens are discarded; magic-link tokens are stored hashed; minimal scopes. Better Auth's `/update-user` is disabled and a magic-link request may not carry a `name`: names are set only through `initialDisplayName` (new account) and `updateDisplayName`. Check every newly enabled Better Auth endpoint for what it lets a user write. **Anonymous-facing flows must go through `callAuth` (`src/lib/auth.ts`), never `auth.api.*`**: direct API calls skip the rate limiter (12 requests sent 12 e-mails in a test).
   - Sessions end after `SESSION_DAYS` days without use (1 by default; `updateAge` is an hour and must stay shorter than the lifetime, or a session is never extended).
   - Passkeys (`@better-auth/passkey`, same version as `better-auth`) are a way back into an account, never a way to make one: adding one needs a session less than a day old, PIN or biometrics are required, and the owner is told by e-mail. The browser names nothing (`name` is refused, `update-passkey` is off). Changing the app's host invalidates every passkey.
5. **Money:** contributors see contribution details only for pools they belong to. **No real payment processing for gifts in v1**; the app only records each member's share (marking a contribution as paid is not built), which avoids PCI scope.
6. **Signed-in responses are never cached** (`Cache-Control: no-store`, set in `plugin@auth.ts`): without it the browser's Back button showed a private list after sign-out. **Every error page a person can see is a page of the app** (`404.tsx`, `error.tsx`, or a redirect to one of the app's pages), never the framework's page or an endpoint's JSON; `tests/e2e/smoke.mjs` checks. **Web hygiene:** parameterized queries (Drizzle), CSRF protection, rate limiting on auth and reservation endpoints, HTTPS, secure cookie flags, dependency scanning (the Qwik ecosystem is young).
7. **Logs and client address:** URLs carry share and sign-in tokens, so log them only through `safeUrl`. Errors from `withUserContext` carry the query text, code and message but no values: keep it that way. E-mails are printed to the log only with `NODE_ENV=development` (`pnpm dev`); anywhere else missing Mailtrap settings are an error. The limiter trusts `x-forwarded-for`, so anything handed to `auth.handler` goes through `withClientIp` or `callAuth`. Behind a proxy set `ORIGIN` and `CLIENT_IP_HEADER` (see `.env.example`).
8. **Never `drizzle-kit push`:** it does not know the hand-written SQL and would drop every policy. Migrations only.

### DB connection conventions

- Four roles, all prefixed `mochi_` (created by `docker/postgres/init/01-roles.sh`; in production by the platform **before the first migration**):
  - `mochi_admin`: bootstrap superuser, used only by the init script.
  - `mochi_owner`: owns the schema and runs migrations (`DATABASE_URL_MIGRATOR`); **not** a superuser.
  - `mochi_app`: the application at runtime (`DATABASE_URL`); no `SUPERUSER`/`BYPASSRLS`, RLS always applies.
  - `mochi_auth`: Better Auth only (`DATABASE_URL_AUTH`). It may touch `users`, `sessions`, `accounts`, `verifications`, `passkeys` and **nothing else** (plus `take_notice_mails()`, the e-mail queue: it is the only role that may read addresses); `mochi_app` has no access to the four auth tables (no session, OAuth or passkey data reachable from product code).
- Changing a function's return type means `DROP` + `CREATE`, which loses its grants: `GRANT EXECUTE ... TO mochi_app` again in the same migration.
- Tables use `ENABLE`, **not** `FORCE`, row level security. The `SECURITY DEFINER` helpers (owned by `mochi_owner`) rely on the owner's RLS exemption; this is what breaks policy recursion. Never connect the app as `mochi_owner`.
- Raw queries (`tx.execute(sql...)`) get the `pg` driver's default types since drizzle-orm 1.0.0-rc.6: `timestamp`, `timestamptz` and `date` arrive as `Date`, not string. Cast to `::text` when a string is expected (as `cleared_at` is), or type the field as `Date`.
- Every request-scoped transaction must set the identity first. Use the shared helper `withUserContext(db, userId | null, fn)` in `src/lib/db/context.ts`; it uses `set_config('app.current_user_id', $1, true)` (`SET LOCAL` cannot take a bind parameter) and validates the UUID. The identity is `session.user.id` (Better Auth's user id **is** `users.id`); read it with `currentUserId(ev)` from `src/lib/session.ts`.
- Anonymous requests have `current_app_user_id() = NULL` and RLS returns nothing. The public page goes through the narrow definer functions `guest_view_list_by_token` / `guest_count_items_by_token`, which return **no wishes, only their number, and no reservation data** (the owner holds their own links and could otherwise read reservations while logged out).
- Users are created and linked by Better Auth (through `mochi_auth`); `mochi_app` can only `SELECT` from `users` (own row, RLS) and change its own name, language and name-card flag (`UPDATE (display_name, updated_at, locale, locale_chosen, name_card_closed)`). Better Auth declares the last three as `input: false` fields: no endpoint of it writes them. Other people's names come from the `user_public_profiles` view.
- Definer entry points for `mochi_app`: `accept_share_token(token)`, `mark_item_received(item)`, `remove_list_member(list, user)` (these two are the owner's only paths that touch reservations), `leave_pool(pool)`, `leave_list(list)`, `erase_my_account()`, `invite_by_email(list, email, token)`, `is_invitation_token(token)`. Deleting a wish or a list is a plain `DELETE`, editing one a plain `UPDATE`; triggers write the notices. Internal functions (`rebalance_pool_equal`, trigger functions) are not executable by any app role.
- `mochi_app` has only the rights the app uses: no `INSERT` on `activity_events` (database functions write events), no `UPDATE`/`DELETE` on `reservations`, no `DELETE` on shares (they are revoked), pools, contributions or requests; `UPDATE` is granted per column. Add a right only together with the code that needs it.
- A trigger on `gift_contributions` locks its pool with `FOR NO KEY UPDATE`: `FOR UPDATE` conflicts with the foreign key check of the new row and two simultaneous joins deadlock.
- An RLS policy sees the state at the start of the statement. Where a concurrent change matters, a trigger or function locks what it depends on and looks again; lock order is the `lists` row (`FOR KEY SHARE`), the `list_shares` row, then pool, then reservation (contribution rows always after their pool). Foreign key locks and cascades cannot follow that order, so `withUserContext` retries a deadlock victim; its callback must do database work only.
- Join `user_public_profiles` as `cross join lateral (select display_name from user_public_profiles where id = x offset 0)`: a plain join evaluates the view for every user in the database.
- Every `pg` pool needs an `error` listener, or a database restart kills the process.
- A query without a `WHERE` on an RLS table runs the policy on every row in the database: filter by the caller's ids (see `listMyLists`).
- `INSERT ... RETURNING` on `gift_contributions` returns the share as inserted (NULL); in an auto pool a trigger fills it afterwards, so re-select.
- New tables get **no** privileges until a migration grants them; new functions are not executable by PUBLIC (default privileges) until granted.
- Production: `mochi_app` must not have `TEMP` on the database (the definer functions' `search_path` does not exclude temporary tables); revoke `ALL ... FROM PUBLIC` as `docker/postgres/init/01-roles.sh` does.
- Do not commit real passwords; `.env` is git-ignored, `.env.example` documents the variables. Secrets (Better Auth, Google/GitHub, Mailtrap) are never pasted into a chat or committed.
- Local database: `pnpm db:up` / `db:down` / `db:reset` (podman compose; needs `systemctl --user start podman.socket`). Integration tests (wipe and re-migrate `mochi_test`): `pnpm test.integration` (`test.rls`, `test.auth` for one suite; the files must not run in parallel).
- A new grant, table or function must be added to `tests/rls/grants.spec.ts`, which lists the exact rights of `mochi_app` and `mochi_auth`; a new write path gets a wrong-person test in `tests/rls/writes.spec.ts`.
- Mutation tests (`pnpm test.mutation`, `test.mutation.db`; by hand or the `Mutation tests` workflow, never on a schedule or push) cover TypeScript only: no tool checks that a test catches a broken policy, trigger or grant. The database run starts several test runs at once; each takes its own database `mochi_test_<slot>` in `tests/helpers/mutation-run.sh`. Stryker's command runner does not set `STRYKER_MUTATOR_WORKER`: with one shared database every mutant looked killed. A run where nothing survives is a broken run.

---

## 5. Data model

Tables (all UUID primary keys):

- `users` (Better Auth `user`): email (unique), email_verified, display_name (= Better Auth `name`), image, invites_at, locale (NULL, `en` or `sk`: the one last used), locale_chosen, name_card_closed.
- `sessions`, `accounts` (provider_id + account_id unique; provider tokens are not stored), `verifications`: Better Auth core tables, only `mochi_auth` can access them.
- `passkeys`: `@better-auth/passkey`'s table (public key, credential id, counter, authenticator type), only for `mochi_auth`. `erase_my_account()` must delete them: the `users` row stays, so nothing cascades.
- `lists`: owner_id, title, description, event_date (optional).
- `list_items`: list_id, name, description, url, image_url, price, priority (NULL "nice to have", 1, 2), icon (NULL = gift; keys in `src/lib/wish-icons.ts`, checked by the database), is_cleared, cleared_at. Wishes are ordered by priority, then `created_at`: never by anything reservations could move.
- `list_shares`: list_id, token (unique), user_id (nullable until claimed), invited_email, status (`pending`/`accepted`/`revoked`), can_reserve, accepted_at, revoked_at. Unique (list_id, user_id).
- `reservations`: item_id, reserved_by, status (`active`/`cancelled`/`fulfilled`), cancelled_at. **Partial unique index: one `active` reservation per item.**
- `gift_pools`: reservation_id (unique), organizer_id (`ON DELETE RESTRICT`), join_mode (`open`/`approval_required`), split_mode (`auto`; `manual` is switched off).
- `join_requests`: pool_id, user_id, status (`pending`/`approved`/`declined`). Unique (pool_id, user_id).
- `gift_contributions`: pool_id, contributor_id, share_percentage (nullable; CHECK 0 < x <= 100), status (`pending`/`confirmed`). Unique (pool_id, contributor_id).
- `activity_events`: list_id, actor_id, item_id, event_type, visibility_scope, metadata (jsonb).
- `notices`: user_id (recipient), kind, actor_id, list_id (**no FK**), item_id (**no FK**), list_title, item_name, share, mailed_at.

Rules **not** expressible as DB constraints (all enforced in the database):
- Sum of `share_percentage` per pool <= 100: **deferred constraint trigger** (checked at commit, pool row locked, so concurrent transactions cannot both pass).
- Equal split in `auto` pools, the remainder moving with the organizer role: **triggers** (`rebalance_pool_equal` and friends; the switch to `manual` on a hand edit is dormant).
- The list owner can never be a guest of their own list: **trigger** on `list_shares`.
- Organizer transfer only to a current pool member: **RLS `WITH CHECK`**. Nobody changes shares and no contribution row can be re-assigned (no `UPDATE` grant on `gift_contributions`).
- "Organizer cannot leave without transferring", "last member leaves -> reservation cancelled, item available": `leave_pool` / `leave_list`.

An erased account must get nothing new: whatever writes about old data (finished gifts) skips users with `email_verified = false`. Account deletion is `erase_my_account()`, never a `DELETE` on `users` (Better Auth's `deleteUser` stays disabled): the row is kept as "Deleted user" so finished gifts still make sense. A new table or column holding personal data must be added both there and in `exportAccount` (`src/lib/services/account.ts`).

---

## 6. Privacy (EU)

- **GDPR applies from the first user:** privacy policy, legal basis, data export and deletion; design deletion to cascade cleanly through lists, reservations, contributions.
- Better Auth stores only e-mail, display name and (optionally) an image URL, plus session metadata (IP, user agent) and the provider identity; provider tokens are discarded. A passkey adds its public key, credential id, authenticator type and date.
- There is no paid tier and no payment processing (out of scope).
- Expired sessions (IP, user agent) are deleted when the next one is created (`sessions_expire`).
- The export's `activity` list is what RLS lets the user read of their own events, without `metadata`. An owner must never get `guest_only` events there, not even the release their own member removal caused.

---

## 7. Where things live

| Path | Purpose |
|---|---|
| `drizzle/schema.ts` | Drizzle tables, enums, indexes (source of truth). |
| `drizzle/migrations/*_init` | Generated from `schema.ts`: tables, enums, indexes, checks. |
| `drizzle/migrations/*_rules` | Hand-written, everything Drizzle cannot generate: functions (RLS helpers, access functions, anonymous view), RLS policies, `user_public_profiles`, triggers (pool split, activity feed, notices), grants. |
| `src/components/owner-view.tsx`, `guest-view.tsx`, `pool-panel.tsx` | The two halves of the list page and the panel of a gift the viewer is part of. |
| `src/components/mascot.tsx`, `icon.tsx`, `empty-state.tsx` | The mascot's six poses (inline SVG, no text or ids), lucide icons, the card for "empty" and "wrong". |
| `src/components/surprise-preview.tsx` | The signed-out home page's example: one wish as its owner and as the others see it. Made-up data only. |
| `src/components/list-card.tsx`, `copy-link.tsx` | A list on `/` and `/shared/`; the field of a share link with its "Copy" button (`sync$`: Safari wants the click itself). |
| `src/routes/shared/`, `404.tsx`, `error.tsx` | Lists shared with me; the error pages never show the error's message. Only a request with `Accept: text/html` gets them, others get data. |
| `src/lib/mail-html.ts` | HTML of the e-mails: inline styles, no images, escapes every value. Links carry `data-mt-no-track`. |
| `public/favicon.svg`, `apple-touch-icon.png`, `og.png` | Icons and the link preview, drawn from the mascot. The header's logo is `favicon.svg`. |
| `messages/`, `project.inlang/` | The texts and the Paraglide settings; `src/paraglide/` is generated (by Vite, or `pnpm i18n:compile` before lint) and ignored. `messages.spec.ts` checks that both files have the same keys, parameters and plural forms. |
| `src/lib/i18n/` | `locale.ts` (which language), `request.ts` (per request: cookie, account), `m.ts` (`m`, `currentLocale`), `format.ts` (price, percent, names). |
| `src/routes/plugin@locale.ts`, `src/routes/language/`, `src/components/language-switcher.tsx` | The account's language and the switcher. A request without a session needs no environment variable (prerender). |
| `src/lib/pool-amounts.ts` | What each pool member's share is of the wish price (whole cents, the organizer takes the rest). |
| `src/components/celebration.tsx` | Who gave the gift, shown to the owner right after "I received it". |
| `src/components/wish-text.tsx` | Name, link, priority, price and note of a wish, the same in the owner and guest views. |
| `src/components/wish-icon.tsx`, `priority.tsx`, `event-date.tsx` | Icon tile, priority badge and choice, list date (formatted in UTC so server and browser agree). |
| `src/components/qr-code.tsx`, `open-link.tsx` | QR code of a share link (`uqr`); the field on `/` that opens a pasted link (`invitePath`). |
| `src/components/passkeys.tsx` | Passkey sign-in button and the account page card; the Better Auth client is loaded on a click. |
| `src/lib/social.ts`, `public/og.png` | Link preview tags. Nothing about a list goes into them; the invitation page is `noindex`. |
| `src/components/edit-dialog.tsx`, `wish-fields.tsx` | Edit popover (saved values come back on every open, restored by a `sync$` handler: a downloaded one would run over what was typed meanwhile) and the inputs shared by adding and editing a wish. A submit button disabled while the command runs loses the focus: `EditDialog` and `ConfirmAction` give it back. The icon choice is folded by CSS on the chosen radio (`:checked`); `EditDialog` unchecks `data-collapse` boxes on open. |
| `src/lib/notice-mail.ts` | Sends the queued e-mails, in the background (never awaited: timing must not show how many had a gift). |
| `src/lib/rate-limit.ts` | Per-address limit of the invitation page. |
| `src/lib/client-ip.ts`, `safe-url.ts` | Visitor address behind a proxy; request paths that are safe to log. |
| `docker-compose.yml`, `docker/postgres/init/` | Local PostgreSQL 18 and role bootstrap. |
| `Dockerfile`, `.dockerignore` | App image and the `migrate` target. `.dockerignore` is an allow list: add new build inputs there. |
| `.github/` | CI (lint, types, all tests, images, audit; actions pinned to commit SHAs) and Dependabot. |
| `sonar-project.properties` | SonarQube Cloud analysis, run by the `sonar` job in CI (OIDC, no token; not for forks or Dependabot). Coverage is measured for `src/lib` only: tests of anything else need `--coverage.include` (`test.coverage`) and `sonar.coverage.exclusions` changed together. |
| `docs/operations.md` | SQL for the operator (erasure on request, lost e-mail, sign-out, abuse). Change it with the tables and functions it names. |
| `src/lib/db/` | `createDb`, `withUserContext`. |
| `src/lib/auth.ts`, `auth.server.ts`, `mail.ts`, `session.ts`, `send-web-response.ts` | Better Auth config/factory, process-wide instance, Mailtrap sender (official `mailtrap` SDK; optional `MAILTRAP_SANDBOX_ID`), session helpers, Qwik cookie-safe response writer. |
| `src/lib/set-cookie.ts` | Parses Better Auth `Set-Cookie` into Qwik's cookie jar (see Known issues: the Node adapter keeps only one raw `Set-Cookie`). |
| `src/routes/api/auth/[...all]/`, `src/routes/plugin@auth.ts` | Auth endpoints and per-request session resolution. The build prerenders `/404.html` through every route plugin with nothing configured (`.env` is not in the image): a request without a cookie must need no environment variable. `pnpm build` with a `.env` present does not show this, `docker build` does. |
| `src/lib/services/account.ts` | Display name rules (`cleanDisplayName`), the rename, erasure and export. A rename action must also update `session.user.name`, or loaders of the same request show the old one. |
| `src/lib/services/activity.ts` | The feed query: separate branches for own lists (people only) and lists shared with me. |
| `src/lib/services/wishlist.ts` | Application services. **Owner functions never read reservation/pool tables; guest functions are the only readers.** All go through `withUserContext`. |
| `src/lib/commands.ts` | Form-command dispatcher (`runCommand`): maps form fields to services and `UserError` to messages. |
| `src/routes/plugin.ts`, `src/lib/security-headers.ts` | First thing every request goes through (before every `plugin@*`): security headers, the CSRF check and unexpected errors turned into `error.tsx`. The router's `checkOrigin` is off in `fastify-qwik.ts` because it answers with its own unstyled page: never remove the check in `plugin.ts`. Security headers: in the built app scripts need the per-request nonce (Qwik adds it to its own); no `form-action` (it would block OAuth redirects). Static files get no headers: set them on the proxy. |
| `src/lib/required-env.ts` | Variables the server refuses to start without; add new mandatory ones here. Also `sessionDays` (`SESSION_DAYS`). |
| `src/routes/privacy/` | Privacy page; the controller comes from the environment. |
| `src/lib/redirect.ts` | `safeRedirectPath` (open-redirect guard), `loginUrl`, `invitePath`. |
| `src/routes/` | `layout.tsx` (navbar), `index.tsx` (my lists / create), `login/`, `lists/[id]/` (owner view vs guest view), `account/` (display name, data export, account deletion), `activity/` (feed), `join/[token]/` (public preview + join). Internal links use the canonical trailing slash (`/lists/<id>/`). Destructive commands ask first (`ConfirmAction`, native popover); a command that changed nothing throws `UserError` instead of reporting success. Actions that end the session submit with `reloadDocument` (a client-side redirect to the current page shows nothing new). |
| `tests/rls/`, `tests/auth/`, `tests/services/`, `tests/helpers/` | Integration tests (`pnpm test.integration`): five roles + owner blindness + pool rules; Better Auth flow and guard rails; services and the owner/guest split. `tests/helpers/authenticator.ts` is a software passkey. |
| `tests/e2e/smoke.mjs` | HTTP end-to-end test against the built server (`pnpm build && pnpm test.e2e`): sign-in, forms, owner blindness over HTTP, cookies, rate limit. |
| `tests/ui/` | Playwright tests of what only a browser shows (`pnpm build && pnpm test.ui`): Chromium and Firefox at 1280 and 390 px, one server per worker on `mochi_test` (not next to `test.integration`, which wipes it). Users sign in with the real magic link from the server log; data is made through the UI; a page error or CSP violation fails the test. Select by role, label or text, never by CSS class. A behaviour is tested here or in `smoke.mjs`, not in both. The browser speaks English unless `visitor(locale)` / `signedIn(prefix, locale)` says otherwise. |
| `src/lib/*.spec.ts` | Unit tests (`pnpm test.unit`). |
| `stryker.unit.config.json`, `stryker.db.config.json` | Mutation tests: modules with unit tests (fast) and the services against the database (slow), each with a `break` threshold. No `incremental` there: with the command runner Stryker does not notice changed tests. A module that can be tested fully without a database belongs in the first. |

Looking at the UI from an agent: if the browser panel is not drawn, drive headless Chromium (not Firefox) with `--headless=new --remote-debugging-port` over the DevTools protocol (Node's `WebSocket`, no new package). Close it with the protocol's `Browser.close`, never by process name (somebody's own browser may be running). Start the built server with `CLIENT_IP_HEADER` so test sign-ins do not share one rate limit. Chromium's virtual authenticator (CDP `WebAuthn.enable`, `addVirtualAuthenticator`) drives passkeys. A closed daisyUI dialog is hidden by `visibility`/`opacity`: a script looking for a button needs `checkVisibility({ visibilityProperty: true, opacityProperty: true })`.

`drizzle-orm` and `drizzle-kit` are pinned to exact versions on purpose: a range like `^1.0.0-rc.6` also matches hash builds such as `1.0.0-rc.5-ab785fc` (semver sorts them higher), so pnpm silently keeps the old build.

Workflow: edit `schema.ts`, `pnpm drizzle:generate`; for SQL Drizzle cannot generate use `drizzle-kit generate --custom --name=...`. Migrations are applied with `pnpm drizzle:migrate`. Agents run it themselves against the **local** database whenever it is needed, without asking (check first that `DATABASE_URL_MIGRATOR` points at localhost). The 22 development migrations were merged into `*_init` and `*_rules` before the first deployment (2026-12-24); once a database exists that must keep its data, only add migrations.

### User-visibility rule (decided)
A user sees their own full profile row. For anyone connected through a shared list (owner/guest, or co-guests) they see **only `display_name`**: never email or account data. UI that names other users must read from `user_public_profiles`, not `users`.

---

## 8. Known issues

Fixed and covered by `tests/`: policy recursion, pool visibility, `user_public_profiles`, anonymous token path, owner "received" flow, pool split and leaving, role isolation, and the findings of the December 2026 repository audit. Still open:

1. **Notice e-mails are sent at most once.** A failed send or a restart in between loses the e-mail (the feed entry stays).
2. **Helper functions are callable by `mochi_app`** (policies need that). They only reveal facts about the caller or about pools the caller is a guest of; keep UUIDs unguessable.
3. **Rate limiting** is on for Better Auth endpoints (in-memory, per instance; the key is the client IP, so deploy behind a proxy that sets it reliably). `/join/<token>/` allows 30 requests a minute per address (`src/lib/rate-limit.ts`, in memory too). It is the only caller of the token functions (`guest_view_list_by_token`, `guest_count_items_by_token`, `accept_share_token`): keep it that way, another path to them would have no limit.
4. **Qwik Router v2 Node adapter writes response headers with `res.setHeader` in a loop**, so several raw `Set-Cookie` headers overwrite each other (only the last survives), and `send(Response)` stores a whole `Set-Cookie` string as the cookie value. Always set cookies through `ev.cookie` (`applySetCookies`). Re-check after Qwik updates (checked on 2.0.0-rc.6, unchanged from rc.5: cookie-jar cookies are written as an array, raw headers are still overwritten and `send(Response)` still stores the whole string, so the workaround stays).
5. Better Auth skips the Origin/`callbackURL` checks when `NODE_ENV=test`; `advanced.disableOriginCheck: false` is set explicitly and covered by tests.
6. **Rare deadlock between removing a wish and leaving its gift** (the feed triggers lock `list_items` through the foreign key while the leaver holds the pool). `withUserContext` retries it, so the only effect is a delay of about a second. Accepted. Under heavy concurrency on one list (about 10 simultaneous actions) an account erasure can lose all three tries; the user gets an error and can repeat it.
7. Not built yet in the UI: view-only links.
8. **Qwik and radio buttons.** It draws `checked` / `selected` as properties only, so `form.reset()` unchecks radios drawn in the browser. And on the first redraw after server rendering it sets `checked={false}` again, which undoes what the user chose. So the add-wish radios have **no** `checked` prop, only `data-default`: `EditDialog` checks them when it opens and after `resetOnSuccess`; saved choices of an edit form are restored through `data-saved`. An expression with `x.value` in JSX props is taken for a signal: take `value` apart first (`PriorityField`).
9. A `devDependency` imported by server code stays external in the Node build and a production install would crash. Put it in `dependencies`, or in `ssr.noExternal` (`adapters/fastify/vite.config.ts`, used for `lucide-static`). The e2e test checks the built imports.
10. Qwik compiles `{signal.value.name}` inside `signal.value && ...` to its own signal expression, which runs again before the branch is gone: where the value can become `null` on the client (the viewer after the session ended), write `signal.value?.name`.
11. **A module-level list that holds lucide icons can be filled with `undefined` in the browser.** The built chunks import each other, so it may be evaluated before the icons are assigned (the phone bar lost the "Activity" icon on the first client navigation). Make it a function that is read while rendering (`places` in `layout.tsx`, `icons` in `activity/index.tsx`). `WISH_ICONS` is still a constant: its chunk is in no import cycle today.

---

## 9. Open questions

- Received gifts (built): cleared items stay in the DB (`is_cleared`, `cleared_at`), the owner has a collapsed "Received gifts" section with name, date and contributor names, guests do not see cleared items in the list, pool members see them under "Finished gifts", no automatic retention (deleted with the list or the account).
- Production provisioning of the `mochi_*` roles and secrets, and the deployment manifests (hosting is not chosen yet).

---

## 10. Next steps

1. The vertical slice exists (sign-in, lists, items, share link, join, reserve, pools, received gifts). The activity feed, list and wish editing, list deletion, account deletion, data export and e-mail invitations are built, as are wish icons and priorities, list dates, the received-gift celebration, QR codes, pasting a link and link previews. The new design (stage 11), the browser tests (stage 14) and the two languages (stage 9) are built. Read data through `withUserContext` only.
2. Wire the real providers: Google and GitHub client credentials, Mailtrap sender (secrets stay out of the repository). Turn off open and click tracking for the Mailtrap sending domain before the first real e-mail (open tracking is on by default; the privacy page promises no tracking).
3. The privacy page (`/privacy/`) is a draft: have it checked before the first real user and set `PRIVACY_CONTROLLER` and `PRIVACY_CONTACT`. It describes what the code does, so change it together with anything that stores or sends personal data.
