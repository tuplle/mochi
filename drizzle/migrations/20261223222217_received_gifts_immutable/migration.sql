-- A received gift is history: the owner can neither change its wish nor delete
-- it (the cascade would take the gift pool with it). Deleting the whole list
-- still cascades. mark_item_received() is SECURITY DEFINER and not affected.
ALTER POLICY list_items_update ON list_items USING (is_list_owner(list_id) AND NOT is_cleared);
--> statement-breakpoint
ALTER POLICY list_items_delete ON list_items USING (is_list_owner(list_id) AND NOT is_cleared);
