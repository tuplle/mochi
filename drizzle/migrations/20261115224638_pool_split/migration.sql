CREATE TYPE "pool_split_mode" AS ENUM('auto', 'manual');--> statement-breakpoint
ALTER TABLE "gift_pools" ADD COLUMN "split_mode" "pool_split_mode" DEFAULT 'auto'::"pool_split_mode" NOT NULL;--> statement-breakpoint
ALTER TABLE "gift_contributions" ALTER COLUMN "share_percentage" DROP NOT NULL;