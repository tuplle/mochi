-- Gifts are split equally, nobody sets shares by hand for now. `split_mode` and the
-- triggers stay, so the manual mode can come back by granting the rights again.
REVOKE UPDATE (share_percentage, status) ON gift_contributions FROM mochi_app;
--> statement-breakpoint
REVOKE UPDATE (split_mode) ON gift_pools FROM mochi_app;
--> statement-breakpoint
-- a new pool may not start in manual mode either: name the columns the app inserts
REVOKE INSERT ON gift_pools FROM mochi_app;
--> statement-breakpoint
GRANT INSERT (reservation_id, organizer_id) ON gift_pools TO mochi_app;
--> statement-breakpoint
-- running gifts split by hand go back to the equal split (trg_gift_pools_split_changed
-- recalculates them); finished gifts keep what they were
UPDATE gift_pools p SET split_mode = 'auto'
FROM reservations r
WHERE r.id = p.reservation_id AND r.status = 'active' AND p.split_mode = 'manual';
