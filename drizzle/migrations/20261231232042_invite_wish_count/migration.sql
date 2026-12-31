-- A visitor of a share link is told how many wishes are open, not which: seeing
-- them needs joining. Like guest_view_list_by_token, nothing about reservations.
DROP FUNCTION guest_view_items_by_token(text);
--> statement-breakpoint
CREATE FUNCTION guest_count_items_by_token(p_token text) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT count(*)::integer
    FROM list_shares s
    JOIN list_items i ON i.list_id = s.list_id
    WHERE s.token = p_token AND s.user_id IS NULL AND s.status = 'pending'
      AND NOT i.is_cleared;
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION guest_count_items_by_token(text) TO mochi_app;
