DROP INDEX "idx_activity_events_visibility";--> statement-breakpoint
CREATE INDEX "idx_activity_events_item" ON "activity_events" ("item_id");