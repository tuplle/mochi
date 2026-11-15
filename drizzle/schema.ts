// ============================================================================
// Mochi — Drizzle schema (source of truth for the tables)
// ============================================================================
// Relations live in ./relations.ts (Drizzle v1 `defineRelations`).
// Drizzle does NOT generate Row-Level Security, the current_app_user_id()
// helper or SECURITY DEFINER functions: those are hand-written custom
// migrations (`drizzle-kit generate --custom`) in ./migrations.
// Cross-row business rules (e.g. sum of share_percentage per pool <= 100)
// are enforced in application transactions.
// ============================================================================

import {
  pgTable,
  pgEnum,
  uuid,
  text,
  boolean,
  numeric,
  smallint,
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

export const shareStatusEnum = pgEnum("share_status", [
  "pending",
  "accepted",
  "revoked",
]);

export const reservationStatusEnum = pgEnum("reservation_status", [
  "active",
  "cancelled",
  "fulfilled",
]);

export const joinModeEnum = pgEnum("join_mode", ["open", "approval_required"]);

export const joinRequestStatusEnum = pgEnum("join_request_status", [
  "pending",
  "approved",
  "declined",
]);

export const contributionStatusEnum = pgEnum("contribution_status", [
  "pending",
  "confirmed",
]);

export const activityVisibilityEnum = pgEnum("activity_visibility", [
  "owner_safe",
  "guest_only",
]);

export const planTierEnum = pgEnum("plan_tier", ["free", "supporter"]);

// ============================================================================
// USERS
// ============================================================================

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull().unique(),
    displayName: text("display_name").notNull(),
    oauthProvider: text("oauth_provider").notNull(),
    oauthSubject: text("oauth_subject").notNull(),
    plan: planTierEnum("plan").notNull().default("free"),
    planRenewsAt: timestamp("plan_renews_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    uniqueOauthIdentity: uniqueIndex("uq_users_oauth_identity").on(
      table.oauthProvider,
      table.oauthSubject
    ),
  })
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    ownerIdx: index("idx_lists_owner").on(table.ownerId),
  })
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
    isCleared: boolean("is_cleared").notNull().default(false),
    clearedAt: timestamp("cleared_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    listIdx: index("idx_list_items_list").on(table.listId),
  })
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => ({
    listIdx: index("idx_list_shares_list").on(table.listId),
    userIdx: index("idx_list_shares_user").on(table.userId),
    uniqueListUser: uniqueIndex("uq_list_shares_list_user").on(
      table.listId,
      table.userId
    ),
  })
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (table) => ({
    itemIdx: index("idx_reservations_item").on(table.itemId),
    userIdx: index("idx_reservations_user").on(table.reservedBy),
    // Partial unique index: only one ACTIVE reservation per item at a time.
    // Drizzle Kit will emit this as a partial index via `.where(...)`.
    oneActivePerItem: uniqueIndex("uq_one_active_reservation_per_item")
      .on(table.itemId)
      .where(sql`${table.status} = 'active'`),
  })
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    organizerIdx: index("idx_gift_pools_organizer").on(table.organizerId),
  })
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (table) => ({
    poolIdx: index("idx_join_requests_pool").on(table.poolId),
    uniquePoolUser: uniqueIndex("uq_join_requests_pool_user").on(
      table.poolId,
      table.userId
    ),
  })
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
    sharePercentage: numeric("share_percentage", {
      precision: 5,
      scale: 2,
    }).notNull(),
    status: contributionStatusEnum("status").notNull().default("pending"),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    poolIdx: index("idx_gift_contributions_pool").on(table.poolId),
    contributorIdx: index("idx_gift_contributions_contributor").on(
      table.contributorId
    ),
    uniquePoolContributor: uniqueIndex("uq_gift_contributions_pool_user").on(
      table.poolId,
      table.contributorId
    ),
    percentageRange: check(
      "chk_share_percentage_range",
      sql`${table.sharePercentage} > 0 AND ${table.sharePercentage} <= 100`
    ),
    // NOTE: sum(share_percentage) <= 100 PER POOL is a cross-row rule and
    // cannot be expressed as a CHECK constraint. Enforce in the application
    // transaction that inserts/updates a contribution, or add a trigger.
  })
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    listCreatedIdx: index("idx_activity_events_list").on(
      table.listId,
      table.createdAt
    ),
    listVisibilityIdx: index("idx_activity_events_visibility").on(
      table.listId,
      table.visibilityScope
    ),
  })
);

// ============================================================================
// BILLING (skeleton — see project notes §8)
// ============================================================================

export const subscriptions = pgTable("subscriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  status: text("status").notNull().default("inactive"),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

