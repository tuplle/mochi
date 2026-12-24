-- The received event keeps names as they were. The ids, in the same order, let account
-- deletion find and replace a name after a rename.
CREATE OR REPLACE FUNCTION mark_item_received(p_item uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user uuid := current_app_user_id();
    v_list uuid;
    v_names jsonb;
    v_ids jsonb;
BEGIN
    SELECT i.list_id INTO v_list
    FROM list_items i JOIN lists l ON l.id = i.list_id
    WHERE i.id = p_item AND l.owner_id = v_user;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'item not found' USING ERRCODE = 'P0002';
    END IF;

    UPDATE list_items
    SET is_cleared = true, cleared_at = now(), updated_at = now()
    WHERE id = p_item AND NOT is_cleared;
    IF NOT FOUND THEN
        RETURN;
    END IF;

    -- waits for a join or leave in flight, so the names are final
    PERFORM 1 FROM reservations WHERE item_id = p_item AND status = 'active' FOR NO KEY UPDATE;

    SELECT COALESCE(jsonb_agg(u.display_name ORDER BY u.display_name, u.id), '[]'::jsonb),
           COALESCE(jsonb_agg(u.id ORDER BY u.display_name, u.id), '[]'::jsonb)
    INTO v_names, v_ids
    FROM reservations r
    JOIN gift_pools p ON p.reservation_id = r.id
    JOIN gift_contributions c ON c.pool_id = p.id
    JOIN users u ON u.id = c.contributor_id
    WHERE r.item_id = p_item AND r.status = 'active';

    UPDATE reservations SET status = 'fulfilled'
    WHERE item_id = p_item AND status = 'active';

    INSERT INTO activity_events (list_id, actor_id, item_id, event_type, visibility_scope, metadata)
    VALUES (v_list, v_user, p_item, 'item_received', 'owner_safe',
            jsonb_build_object('contributors', v_names, 'contributorIds', v_ids));
END;
$$;
