// ============================================================================
// Mochi — Drizzle schema (source of truth for the tables)
// ============================================================================
// Drizzle does NOT generate Row-Level Security, the current_app_user_id()
// helper or SECURITY DEFINER functions: those are hand-written custom
// migrations (`drizzle-kit generate --custom`) in ./migrations.
// Cross-row business rules (e.g. sum of share_percentage per pool <= 100)
// are enforced by the database too, with triggers in those migrations.
// ============================================================================

import {
  pgTable,
  pgEnum,
  uuid,
  text,
  boolean,
  numeric,
  date,
  smallint,
  bigint,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ============================================================================
// ENUMS
// ============================================================================

export const shareStatusEnum = pgEnum("share_status", ["pending", "accepted", "revoked"]);

export const reservationStatusEnum = pgEnum("reservation_status", ["active", "cancelled", "fulfilled"]);

export const joinModeEnum = pgEnum("join_mode", ["open", "approval_required"]);

// `auto`: equal split maintained by the database. `manual` (hand-set shares) is switched off
// for now: the application has no right to set it.
export const poolSplitModeEnum = pgEnum("pool_split_mode", ["auto", "manual"]);

export const joinRequestStatusEnum = pgEnum("join_request_status", ["pending", "approved", "declined"]);

export const contributionStatusEnum = pgEnum("contribution_status", ["pending", "confirmed"]);

export const activityVisibilityEnum = pgEnum("activity_visibility", ["owner_safe", "guest_only"]);

// ============================================================================
// USERS & AUTHENTICATION (Better Auth)
// ============================================================================
// `users`, `sessions`, `accounts`, `verifications` and `passkeys` are the Better Auth
// schema (see src/lib/auth.ts for the model/field mapping). Only the
// `mochi_auth` role may touch the auth tables; `mochi_app` reads `users`
// through RLS and the `user_public_profiles` view.

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    displayName: text("display_name").notNull(),
    image: text("image"),
    // the language last used, for e-mails; `localeChosen`: the person picked it, so it wins over the browser
    locale: text("locale"),
    localeChosen: boolean("locale_chosen").notNull().default(false),
    // the "How should we call you?" card was answered or closed
    nameCardClosed: boolean("name_card_closed").notNull().default(false),
    // when invitations were e-mailed in the last 24 hours, written by `invite_by_email()` only
    invitesAt: timestamp("invites_at", { withTimezone: true })
      .array()
      .notNull()
      .default(sql`'{}'`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [check("users_locale_check", sql`${table.locale} IN ('en', 'sk')`)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("idx_sessions_user").on(table.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Identity at the provider: (provider_id, account_id) is unique.
    providerId: text("provider_id").notNull(),
    accountId: text("account_id").notNull(),
    // Provider tokens are never needed by the app and are discarded by a
    // Better Auth database hook; the columns exist because the core schema has them.
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("idx_accounts_user").on(table.userId),
    uniqueIndex("uq_accounts_provider_account").on(table.providerId, table.accountId),
  ],
);

export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("idx_verifications_identifier").on(table.identifier)],
);

/** WebAuthn credentials (`@better-auth/passkey`). The property names are the plugin's field names. */
export const passkeys = pgTable(
  "passkeys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull().unique(),
    // an unsigned 32 bit number: `integer` is too small
    counter: bigint("counter", { mode: "number" }).notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    aaguid: text("aaguid"),
  },
  (table) => [index("idx_passkeys_user").on(table.userId)],
);

// ============================================================================
// LISTS & ITEMS
// ============================================================================

export const lists = pgTable(
  "lists",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    // the birthday or celebration the list is for
    eventDate: date("event_date"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_lists_owner").on(table.ownerId)],
);

export const listItems = pgTable(
  "list_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    listId: uuid("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    url: text("url"),
    imageUrl: text("image_url"),
    price: numeric("price", { precision: 10, scale: 2 }),
    priority: smallint("priority"),
    // NULL is the default, a gift; the keys are those of src/lib/wish-icons.ts
    icon: text("icon"),
    isCleared: boolean("is_cleared").notNull().default(false),
    clearedAt: timestamp("cleared_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_list_items_list").on(table.listId),
    // NULL is "nice to have"
    check("list_items_priority_check", sql`${table.priority} IN (1, 2)`),
    check(
      "list_items_icon_check",
      sql`${table.icon} IN ('gift', 'book', 'headphones', 'music', 'game', 'puzzle', 'art', 'camera', 'computer', 'phone', 'watch', 'jewellery', 'clothes', 'shoes', 'bike', 'sport', 'outdoor', 'travel', 'ticket', 'kitchen', 'drink', 'home', 'garden', 'pet')`,
    ),
  ],
);

// ============================================================================
// LIST SHARING
// ============================================================================

export const listShares = pgTable(
  "list_shares",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    listId: uuid("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    invitedEmail: text("invited_email"),
    status: shareStatusEnum("status").notNull().default("pending"),
    canReserve: boolean("can_reserve").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_list_shares_list").on(table.listId),
    index("idx_list_shares_user").on(table.userId),
    uniqueIndex("uq_list_shares_list_user").on(table.listId, table.userId),
  ],
);

// ============================================================================
// RESERVATIONS
// ============================================================================

export const reservations = pgTable(
  "reservations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => listItems.id, { onDelete: "cascade" }),
    reservedBy: uuid("reserved_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: reservationStatusEnum("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_reservations_item").on(table.itemId),
    index("idx_reservations_user").on(table.reservedBy),
    // Partial unique index: only one ACTIVE reservation per item at a time.
    // Drizzle Kit will emit this as a partial index via `.where(...)`.
    uniqueIndex("uq_one_active_reservation_per_item")
      .on(table.itemId)
      .where(sql`${table.status} = 'active'`),
  ],
);

// ============================================================================
// GIFT POOLS
// ============================================================================

export const giftPools = pgTable(
  "gift_pools",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reservationId: uuid("reservation_id")
      .notNull()
      .unique()
      .references(() => reservations.id, { onDelete: "cascade" }),
    organizerId: uuid("organizer_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    joinMode: joinModeEnum("join_mode").notNull().default("open"),
    splitMode: poolSplitModeEnum("split_mode").notNull().default("auto"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_gift_pools_organizer").on(table.organizerId)],
);

export const joinRequests = pgTable(
  "join_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    poolId: uuid("pool_id")
      .notNull()
      .references(() => giftPools.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: joinRequestStatusEnum("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_join_requests_pool").on(table.poolId),
    uniqueIndex("uq_join_requests_pool_user").on(table.poolId, table.userId),
  ],
);

export const giftContributions = pgTable(
  "gift_contributions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    poolId: uuid("pool_id")
      .notNull()
      .references(() => giftPools.id, { onDelete: "cascade" }),
    contributorId: uuid("contributor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // NULL only until the split trigger runs, or in a finished gift that was split by hand.
    sharePercentage: numeric("share_percentage", {
      precision: 5,
      scale: 2,
    }),
    status: contributionStatusEnum("status").notNull().default("pending"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_gift_contributions_pool").on(table.poolId),
    index("idx_gift_contributions_contributor").on(table.contributorId),
    uniqueIndex("uq_gift_contributions_pool_user").on(table.poolId, table.contributorId),
    check("chk_share_percentage_range", sql`${table.sharePercentage} > 0 AND ${table.sharePercentage} <= 100`),
    // sum(share_percentage) <= 100 PER POOL is a cross-row rule: enforced by a
    // deferred constraint trigger (see the rules migration).
  ],
);

// ============================================================================
// ACTIVITY FEED
// ============================================================================

export const activityEvents = pgTable(
  "activity_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    listId: uuid("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    itemId: uuid("item_id").references(() => listItems.id, {
      onDelete: "set null",
    }),
    eventType: text("event_type").notNull(),
    visibilityScope: activityVisibilityEnum("visibility_scope").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_activity_events_list").on(table.listId, table.createdAt),
    // received gifts are looked up by wish, and deleting a wish does the same
    index("idx_activity_events_item").on(table.itemId),
  ],
);

// ============================================================================
// PERSONAL NOTICES: news for one person that may outlive the list it is about
// (so no foreign key to the list). Written by database triggers only; the
// recipient reads them for 30 days. Also the queue for the e-mail about a
// deleted list (`mailed_at`).
// ============================================================================

export const notices = pgTable(
  "notices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    actorId: uuid("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    listId: uuid("list_id"),
    itemId: uuid("item_id"), // no foreign key either: only to replace an older notice
    listTitle: text("list_title").notNull(),
    itemName: text("item_name").notNull(),
    share: numeric("share", { precision: 5, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    mailedAt: timestamp("mailed_at", { withTimezone: true }),
  },
  (table) => [index("idx_notices_user").on(table.userId, table.createdAt)],
);
