CREATE TYPE "activity_visibility" AS ENUM('owner_safe', 'guest_only');--> statement-breakpoint
CREATE TYPE "contribution_status" AS ENUM('pending', 'confirmed');--> statement-breakpoint
CREATE TYPE "join_mode" AS ENUM('open', 'approval_required');--> statement-breakpoint
CREATE TYPE "join_request_status" AS ENUM('pending', 'approved', 'declined');--> statement-breakpoint
CREATE TYPE "pool_split_mode" AS ENUM('auto', 'manual');--> statement-breakpoint
CREATE TYPE "reservation_status" AS ENUM('active', 'cancelled', 'fulfilled');--> statement-breakpoint
CREATE TYPE "share_status" AS ENUM('pending', 'accepted', 'revoked');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" uuid NOT NULL,
	"provider_id" text NOT NULL,
	"account_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "activity_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"list_id" uuid NOT NULL,
	"actor_id" uuid,
	"item_id" uuid,
	"event_type" text NOT NULL,
	"visibility_scope" "activity_visibility" NOT NULL,
	"metadata" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gift_contributions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"pool_id" uuid NOT NULL,
	"contributor_id" uuid NOT NULL,
	"share_percentage" numeric(5,2),
	"status" "contribution_status" DEFAULT 'pending'::"contribution_status" NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_share_percentage_range" CHECK ("share_percentage" > 0 AND "share_percentage" <= 100)
);
--> statement-breakpoint
CREATE TABLE "gift_pools" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"reservation_id" uuid NOT NULL UNIQUE,
	"organizer_id" uuid NOT NULL,
	"join_mode" "join_mode" DEFAULT 'open'::"join_mode" NOT NULL,
	"split_mode" "pool_split_mode" DEFAULT 'auto'::"pool_split_mode" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "join_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"pool_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" "join_request_status" DEFAULT 'pending'::"join_request_status" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "list_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"list_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"url" text,
	"image_url" text,
	"price" numeric(10,2),
	"priority" smallint,
	"icon" text,
	"is_cleared" boolean DEFAULT false NOT NULL,
	"cleared_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "list_items_priority_check" CHECK ("priority" IN (1, 2)),
	CONSTRAINT "list_items_icon_check" CHECK ("icon" IN ('gift', 'book', 'headphones', 'music', 'game', 'puzzle', 'art', 'camera', 'computer', 'phone', 'watch', 'jewellery', 'clothes', 'shoes', 'bike', 'sport', 'outdoor', 'travel', 'ticket', 'kitchen', 'drink', 'home', 'garden', 'pet'))
);
--> statement-breakpoint
CREATE TABLE "list_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"list_id" uuid NOT NULL,
	"token" text NOT NULL UNIQUE,
	"user_id" uuid,
	"invited_email" text,
	"status" "share_status" DEFAULT 'pending'::"share_status" NOT NULL,
	"can_reserve" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"event_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"actor_id" uuid,
	"list_id" uuid,
	"item_id" uuid,
	"list_title" text NOT NULL,
	"item_name" text NOT NULL,
	"share" numeric(5,2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"mailed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"item_id" uuid NOT NULL,
	"reserved_by" uuid NOT NULL,
	"status" "reservation_status" DEFAULT 'active'::"reservation_status" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" uuid NOT NULL,
	"token" text NOT NULL UNIQUE,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"email" text NOT NULL UNIQUE,
	"email_verified" boolean DEFAULT false NOT NULL,
	"display_name" text NOT NULL,
	"image" text,
	"invites_at" timestamp with time zone[] DEFAULT '{}'::timestamp with time zone[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_accounts_user" ON "accounts" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_accounts_provider_account" ON "accounts" ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "idx_activity_events_list" ON "activity_events" ("list_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_activity_events_visibility" ON "activity_events" ("list_id","visibility_scope");--> statement-breakpoint
CREATE INDEX "idx_gift_contributions_pool" ON "gift_contributions" ("pool_id");--> statement-breakpoint
CREATE INDEX "idx_gift_contributions_contributor" ON "gift_contributions" ("contributor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_gift_contributions_pool_user" ON "gift_contributions" ("pool_id","contributor_id");--> statement-breakpoint
CREATE INDEX "idx_gift_pools_organizer" ON "gift_pools" ("organizer_id");--> statement-breakpoint
CREATE INDEX "idx_join_requests_pool" ON "join_requests" ("pool_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_join_requests_pool_user" ON "join_requests" ("pool_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_list_items_list" ON "list_items" ("list_id");--> statement-breakpoint
CREATE INDEX "idx_list_shares_list" ON "list_shares" ("list_id");--> statement-breakpoint
CREATE INDEX "idx_list_shares_user" ON "list_shares" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_list_shares_list_user" ON "list_shares" ("list_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_lists_owner" ON "lists" ("owner_id");--> statement-breakpoint
CREATE INDEX "idx_notices_user" ON "notices" ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_reservations_item" ON "reservations" ("item_id");--> statement-breakpoint
CREATE INDEX "idx_reservations_user" ON "reservations" ("reserved_by");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_one_active_reservation_per_item" ON "reservations" ("item_id") WHERE "status" = 'active';--> statement-breakpoint
CREATE INDEX "idx_sessions_user" ON "sessions" ("user_id");--> statement-breakpoint
CREATE INDEX "idx_verifications_identifier" ON "verifications" ("identifier");--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_list_id_lists_id_fkey" FOREIGN KEY ("list_id") REFERENCES "lists"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_actor_id_users_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_item_id_list_items_id_fkey" FOREIGN KEY ("item_id") REFERENCES "list_items"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "gift_contributions" ADD CONSTRAINT "gift_contributions_pool_id_gift_pools_id_fkey" FOREIGN KEY ("pool_id") REFERENCES "gift_pools"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "gift_contributions" ADD CONSTRAINT "gift_contributions_contributor_id_users_id_fkey" FOREIGN KEY ("contributor_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "gift_pools" ADD CONSTRAINT "gift_pools_reservation_id_reservations_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "gift_pools" ADD CONSTRAINT "gift_pools_organizer_id_users_id_fkey" FOREIGN KEY ("organizer_id") REFERENCES "users"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "join_requests" ADD CONSTRAINT "join_requests_pool_id_gift_pools_id_fkey" FOREIGN KEY ("pool_id") REFERENCES "gift_pools"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "join_requests" ADD CONSTRAINT "join_requests_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_list_id_lists_id_fkey" FOREIGN KEY ("list_id") REFERENCES "lists"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "list_shares" ADD CONSTRAINT "list_shares_list_id_lists_id_fkey" FOREIGN KEY ("list_id") REFERENCES "lists"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "list_shares" ADD CONSTRAINT "list_shares_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_owner_id_users_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_actor_id_users_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_item_id_list_items_id_fkey" FOREIGN KEY ("item_id") REFERENCES "list_items"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_reserved_by_users_id_fkey" FOREIGN KEY ("reserved_by") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;