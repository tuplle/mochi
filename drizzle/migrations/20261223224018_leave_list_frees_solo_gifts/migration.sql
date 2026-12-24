-- Leaving a list frees the gifts held alone; a gift others joined must be handed over first.
CREATE OR REPLACE FUNCTION leave_list(p_list uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user uuid := current_app_user_id();
BEGIN
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'authentication required' USING ERRCODE = '28000';
    END IF;
    IF NOT is_list_guest(p_list) THEN
        RAISE EXCEPTION 'list not found' USING ERRCODE = 'P0002';
    END IF;
    -- waits for a removal in flight: its 'revoked' row must not be deleted below
    PERFORM 1 FROM list_shares
    WHERE list_id = p_list AND user_id = v_user AND status = 'accepted'
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'list not found' USING ERRCODE = 'P0002';
    END IF;
    -- waits for a handover in flight, so the organizer check below is current
    PERFORM 1
    FROM gift_pools p
    JOIN reservations r ON r.id = p.reservation_id
    JOIN list_items i ON i.id = r.item_id
    JOIN gift_contributions c ON c.pool_id = p.id AND c.contributor_id = v_user
    WHERE i.list_id = p_list AND r.status = 'active'
    ORDER BY p.id
    FOR UPDATE OF p, r;

    IF EXISTS (
        SELECT 1
        FROM gift_pools p
        JOIN reservations r ON r.id = p.reservation_id
        JOIN list_items i ON i.id = r.item_id
        WHERE i.list_id = p_list AND p.organizer_id = v_user AND r.status = 'active'
          AND (SELECT count(*) FROM gift_contributions c WHERE c.pool_id = p.id) > 1
    ) THEN
        RAISE EXCEPTION 'transfer the organizer role of shared gifts first' USING ERRCODE = 'P0001';
    END IF;

    -- a gift held alone is freed, as in leave_pool; the pools are locked above
    WITH freed AS (
        UPDATE reservations r SET status = 'cancelled', cancelled_at = now()
        FROM gift_pools p, list_items i
        WHERE p.reservation_id = r.id AND r.item_id = i.id
          AND i.list_id = p_list AND r.status = 'active' AND p.organizer_id = v_user
        RETURNING r.id
    )
    DELETE FROM gift_pools p USING freed WHERE p.reservation_id = freed.id;

    DELETE FROM gift_contributions c
    USING gift_pools p, reservations r, list_items i
    WHERE c.pool_id = p.id AND p.reservation_id = r.id AND r.item_id = i.id
      AND i.list_id = p_list AND r.status = 'active' AND c.contributor_id = v_user;

    DELETE FROM join_requests jr
    USING gift_pools p, reservations r, list_items i
    WHERE jr.pool_id = p.id AND p.reservation_id = r.id AND r.item_id = i.id
      AND i.list_id = p_list AND jr.user_id = v_user;

    DELETE FROM list_shares WHERE list_id = p_list AND user_id = v_user;

    INSERT INTO activity_events (list_id, actor_id, event_type, visibility_scope)
    VALUES (p_list, v_user, 'guest_left', 'owner_safe');
END;
$$;
