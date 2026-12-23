-- ============================================================================
-- Custom migration: fixes from the repository audit
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Joining at the same moment deadlocked
-- ----------------------------------------------------------------------------
-- The foreign key check of a new contribution holds KEY SHARE on the pool row.
-- FOR UPDATE conflicts with that, so two joins waited for each other.
-- FOR NO KEY UPDATE still serializes them and does not conflict with KEY SHARE.
CREATE OR REPLACE FUNCTION gift_contributions_check_total() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_total numeric;
BEGIN
    PERFORM 1 FROM gift_pools WHERE id = NEW.pool_id FOR NO KEY UPDATE;
    SELECT COALESCE(SUM(share_percentage), 0) INTO v_total
    FROM gift_contributions
    WHERE pool_id = NEW.pool_id;
    IF v_total > 100 THEN
        RAISE EXCEPTION 'contribution percentages of a pool must not exceed 100'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION rebalance_pool_equal(p_pool uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_org uuid;
    v_n int;
    v_base numeric;
    v_holder uuid;
BEGIN
    SELECT organizer_id INTO v_org FROM gift_pools WHERE id = p_pool FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN;                       -- the pool is being deleted
    END IF;

    SELECT count(*) INTO v_n FROM gift_contributions WHERE pool_id = p_pool;
    IF v_n = 0 THEN
        RETURN;
    END IF;

    v_base := trunc(100::numeric / v_n, 2);

    -- The organizer takes the remainder; should the organizer have no row
    -- (cannot happen through the app), the earliest member takes it.
    SELECT id INTO v_holder
    FROM gift_contributions
    WHERE pool_id = p_pool
    ORDER BY (contributor_id = v_org) DESC, joined_at, id
    LIMIT 1;

    UPDATE gift_contributions SET share_percentage = v_base
    WHERE pool_id = p_pool AND id <> v_holder
      AND share_percentage IS DISTINCT FROM v_base;

    UPDATE gift_contributions SET share_percentage = 100 - v_base * (v_n - 1)
    WHERE id = v_holder
      AND share_percentage IS DISTINCT FROM (100 - v_base * (v_n - 1));
END;
$$;
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 2. A policy is checked against the state at the start of the statement. These
--    triggers lock what it depended on and look again: the person is still on
--    the list (they may be leaving or being removed), the item is still open
--    and the gift not finished. AFTER INSERT: callers without the right are
--    still turned away by RLS first.
--    Lock order everywhere: list_shares row, then pool, then reservation.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION require_list_member(p_list uuid, p_user uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM 1 FROM list_shares
    WHERE list_id = p_list AND user_id = p_user AND status = 'accepted'
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'you are no longer on this list' USING ERRCODE = 'P0001';
    END IF;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION reservations_still_allowed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_list uuid;
    v_cleared boolean;
BEGIN
    SELECT list_id INTO v_list FROM list_items WHERE id = NEW.item_id;
    PERFORM require_list_member(v_list, NEW.reserved_by);
    SELECT is_cleared INTO v_cleared FROM list_items WHERE id = NEW.item_id FOR SHARE;
    IF v_cleared AND NEW.status = 'active' THEN
        RAISE EXCEPTION 'this item is no longer available' USING ERRCODE = 'P0001';
    END IF;
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_reservations_still_allowed
    AFTER INSERT ON reservations
    FOR EACH ROW EXECUTE FUNCTION reservations_still_allowed();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION pool_entry_still_allowed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user uuid;
    v_list uuid;
    v_status reservation_status;
BEGIN
    IF TG_TABLE_NAME = 'gift_contributions' THEN
        v_user := NEW.contributor_id;
    ELSE
        v_user := NEW.user_id;
    END IF;
    SELECT i.list_id INTO v_list
    FROM gift_pools p
    JOIN reservations r ON r.id = p.reservation_id
    JOIN list_items i ON i.id = r.item_id
    WHERE p.id = NEW.pool_id;
    PERFORM require_list_member(v_list, v_user);

    SELECT r.status INTO v_status
    FROM reservations r JOIN gift_pools p ON p.reservation_id = r.id
    WHERE p.id = NEW.pool_id
    FOR SHARE OF r;
    IF v_status <> 'active' THEN
        RAISE EXCEPTION 'this gift is already finished' USING ERRCODE = 'P0001';
    END IF;
    RETURN NULL;
END;
$$;
--> statement-breakpoint
-- the names sort before trg_gift_contributions_rebalance, which locks the pool
CREATE TRIGGER trg_gift_contributions_allowed
    AFTER INSERT ON gift_contributions
    FOR EACH ROW EXECUTE FUNCTION pool_entry_still_allowed();
--> statement-breakpoint
CREATE TRIGGER trg_join_requests_allowed
    AFTER INSERT ON join_requests
    FOR EACH ROW EXECUTE FUNCTION pool_entry_still_allowed();
--> statement-breakpoint

-- The policy saw the new organizer as a member; they may have left since.
CREATE OR REPLACE FUNCTION gift_pools_organizer_is_member() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NEW.organizer_id IS DISTINCT FROM OLD.organizer_id AND NOT EXISTS (
        SELECT 1 FROM gift_contributions WHERE pool_id = NEW.id AND contributor_id = NEW.organizer_id
    ) THEN
        RAISE EXCEPTION 'that person is no longer part of this gift' USING ERRCODE = 'P0001';
    END IF;
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_gift_pools_organizer_is_member
    AFTER UPDATE OF organizer_id ON gift_pools
    FOR EACH ROW EXECUTE FUNCTION gift_pools_organizer_is_member();
--> statement-breakpoint

-- rows already stuck that way
UPDATE reservations r SET status = 'fulfilled'
FROM list_items i
WHERE i.id = r.item_id AND i.is_cleared AND r.status = 'active';
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 3. "Received": a second call wiped the contributor names, and two people
--    with the same name were merged. The item is cleared FIRST (this waits for
--    a reservation in flight), and an already cleared item changes nothing.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION mark_item_received(p_item uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user uuid := current_app_user_id();
    v_list uuid;
    v_names jsonb;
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

    SELECT COALESCE(jsonb_agg(u.display_name ORDER BY u.display_name), '[]'::jsonb) INTO v_names
    FROM reservations r
    JOIN gift_pools p ON p.reservation_id = r.id
    JOIN gift_contributions c ON c.pool_id = p.id
    JOIN users u ON u.id = c.contributor_id
    WHERE r.item_id = p_item AND r.status = 'active';

    UPDATE reservations SET status = 'fulfilled'
    WHERE item_id = p_item AND status = 'active';

    INSERT INTO activity_events (list_id, actor_id, item_id, event_type, visibility_scope, metadata)
    VALUES (v_list, v_user, p_item, 'item_received', 'owner_safe',
            jsonb_build_object('contributors', v_names));
END;
$$;
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 4. A finished gift (reservation 'fulfilled') is history: nobody joins it,
--    nobody leaves it, and its members keep seeing each other's name.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION can_join_pool(p_pool uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM gift_pools p
        JOIN reservations r ON r.id = p.reservation_id
        WHERE p.id = p_pool
          AND r.status = 'active'
          AND is_pool_guest(p.id)
          AND (
              p.join_mode = 'open'
              OR p.organizer_id = current_app_user_id()
              OR EXISTS (
                  SELECT 1 FROM join_requests jr
                  WHERE jr.pool_id = p.id
                    AND jr.user_id = current_app_user_id()
                    AND jr.status = 'approved'
              )
          )
    );
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION leave_pool(p_pool uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user uuid := current_app_user_id();
    v_org uuid;
    v_res uuid;
    v_members int;
BEGIN
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'authentication required' USING ERRCODE = '28000';
    END IF;

    SELECT organizer_id, reservation_id INTO v_org, v_res
    FROM gift_pools WHERE id = p_pool FOR UPDATE;
    IF NOT FOUND OR NOT is_pool_member(p_pool, v_user) THEN
        RAISE EXCEPTION 'pool not found' USING ERRCODE = 'P0002';
    END IF;
    PERFORM 1 FROM reservations WHERE id = v_res AND status = 'active' FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'this gift is already finished' USING ERRCODE = 'P0001';
    END IF;

    SELECT count(*) INTO v_members FROM gift_contributions WHERE pool_id = p_pool;

    IF v_org = v_user THEN
        IF v_members > 1 THEN
            RAISE EXCEPTION 'transfer the organizer role first' USING ERRCODE = 'P0001';
        END IF;
        UPDATE reservations SET status = 'cancelled', cancelled_at = now() WHERE id = v_res;
        DELETE FROM gift_pools WHERE id = p_pool;      -- cascades members and requests
    ELSE
        DELETE FROM gift_contributions WHERE pool_id = p_pool AND contributor_id = v_user;
        DELETE FROM join_requests WHERE pool_id = p_pool AND user_id = v_user;
    END IF;
END;
$$;
--> statement-breakpoint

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
    ) THEN
        RAISE EXCEPTION 'transfer the organizer role or leave your pools first' USING ERRCODE = 'P0001';
    END IF;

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
--> statement-breakpoint

-- The organizer of a finished gift has nothing left to organize.
CREATE OR REPLACE FUNCTION is_pool_organizer(p_pool uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM gift_pools p
        JOIN reservations r ON r.id = p.reservation_id
        WHERE p.id = p_pool AND p.organizer_id = current_app_user_id() AND r.status = 'active'
    );
$$;
--> statement-breakpoint
ALTER POLICY gift_pools_update ON gift_pools USING (is_pool_organizer(id));
--> statement-breakpoint

-- Same view as in user_visibility, plus people who share a gift pool with you
-- (they may have left the list after the gift was given).
CREATE OR REPLACE VIEW user_public_profiles
WITH (security_barrier = true) AS
SELECT u.id, u.display_name
FROM users u
WHERE
    u.id = current_app_user_id()

    OR EXISTS (
        SELECT 1
        FROM lists l
        JOIN list_shares s ON s.list_id = l.id
        WHERE l.owner_id = u.id
          AND s.user_id = current_app_user_id()
          AND s.status = 'accepted'
    )

    OR EXISTS (
        SELECT 1
        FROM lists l
        JOIN list_shares s ON s.list_id = l.id
        WHERE l.owner_id = current_app_user_id()
          AND s.user_id = u.id
          AND s.status = 'accepted'
    )

    OR EXISTS (
        SELECT 1
        FROM list_shares s1
        JOIN list_shares s2 ON s1.list_id = s2.list_id
        WHERE s1.user_id = u.id
          AND s1.status = 'accepted'
          AND s2.user_id = current_app_user_id()
          AND s2.status = 'accepted'
    )

    OR EXISTS (
        SELECT 1
        FROM gift_contributions c1
        JOIN gift_contributions c2 ON c2.pool_id = c1.pool_id
        WHERE c1.contributor_id = u.id
          AND c2.contributor_id = current_app_user_id()
    );
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 5. The owner removes a person from the list. Returns nothing and reports the
--    same whether or not they had gifts, so the owner learns nothing. Their
--    share stays as 'revoked', so no link lets them back in.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION remove_list_member(p_list uuid, p_user uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_pool record;
    v_heir uuid;
BEGIN
    IF NOT is_list_owner(p_list) THEN
        RAISE EXCEPTION 'member not found' USING ERRCODE = 'P0002';
    END IF;
    -- waits for a reserve, join or leave of that person; later ones are refused
    PERFORM 1 FROM list_shares
    WHERE list_id = p_list AND user_id = p_user AND status = 'accepted'
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'member not found' USING ERRCODE = 'P0002';
    END IF;

    FOR v_pool IN
        SELECT p.id, p.reservation_id, p.organizer_id
        FROM gift_pools p
        JOIN reservations r ON r.id = p.reservation_id
        JOIN list_items i ON i.id = r.item_id
        JOIN gift_contributions c ON c.pool_id = p.id AND c.contributor_id = p_user
        WHERE i.list_id = p_list AND r.status = 'active'
        ORDER BY p.id
        FOR UPDATE OF p, r
    LOOP
        IF v_pool.organizer_id = p_user THEN
            SELECT contributor_id INTO v_heir FROM gift_contributions
            WHERE pool_id = v_pool.id AND contributor_id <> p_user
            ORDER BY joined_at, id LIMIT 1;
            IF NOT FOUND THEN
                UPDATE reservations SET status = 'cancelled', cancelled_at = now() WHERE id = v_pool.reservation_id;
                DELETE FROM gift_pools WHERE id = v_pool.id;
                CONTINUE;
            END IF;
            UPDATE gift_pools SET organizer_id = v_heir WHERE id = v_pool.id;
        END IF;
        DELETE FROM gift_contributions WHERE pool_id = v_pool.id AND contributor_id = p_user;
    END LOOP;

    DELETE FROM join_requests jr
    USING gift_pools p, reservations r, list_items i
    WHERE jr.pool_id = p.id AND p.reservation_id = r.id AND r.item_id = i.id
      AND i.list_id = p_list AND jr.user_id = p_user;

    UPDATE list_shares SET status = 'revoked', revoked_at = now()
    WHERE list_id = p_list AND user_id = p_user;
END;
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION remove_list_member(uuid, uuid) TO mochi_app;
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 6. The application role keeps only the rights the application uses
-- ----------------------------------------------------------------------------

-- Events are written by the database functions only.
DROP POLICY activity_events_insert ON activity_events;
--> statement-breakpoint
REVOKE INSERT ON activity_events FROM mochi_app;
--> statement-breakpoint

-- Guest-only events: only members of a gift pool on that item.
CREATE OR REPLACE FUNCTION is_item_pool_member(p_item uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM reservations r
        JOIN gift_pools p ON p.reservation_id = r.id
        JOIN gift_contributions c ON c.pool_id = p.id
        WHERE r.item_id = p_item AND c.contributor_id = current_app_user_id()
    );
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION is_item_pool_member(uuid) TO mochi_app;
--> statement-breakpoint
DROP POLICY activity_events_select ON activity_events;
--> statement-breakpoint
CREATE POLICY activity_events_select ON activity_events FOR SELECT
    USING (
        (is_list_owner(list_id) AND visibility_scope = 'owner_safe')
        OR (is_list_guest(list_id) AND (visibility_scope = 'owner_safe' OR is_item_pool_member(item_id)))
    );
--> statement-breakpoint

-- Reservations change only through leave_pool / mark_item_received / remove_list_member.
DROP POLICY reservations_update ON reservations;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON reservations FROM mochi_app;
--> statement-breakpoint

DROP POLICY gift_pools_delete ON gift_pools;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON gift_pools FROM mochi_app;
--> statement-breakpoint
GRANT UPDATE (join_mode, split_mode, organizer_id) ON gift_pools TO mochi_app;
--> statement-breakpoint

DROP POLICY gift_contributions_delete ON gift_contributions;
--> statement-breakpoint
REVOKE DELETE ON gift_contributions FROM mochi_app;
--> statement-breakpoint

-- Only the organizer decides a request, and a new request is always 'pending'.
DROP POLICY join_requests_insert ON join_requests;
--> statement-breakpoint
CREATE POLICY join_requests_insert ON join_requests FOR INSERT
    WITH CHECK (user_id = current_app_user_id() AND status = 'pending' AND is_pool_guest(pool_id));
--> statement-breakpoint
DROP POLICY join_requests_update ON join_requests;
--> statement-breakpoint
CREATE POLICY join_requests_update ON join_requests FOR UPDATE
    USING (is_pool_organizer(pool_id))
    WITH CHECK (is_pool_organizer(pool_id));
--> statement-breakpoint
REVOKE UPDATE, DELETE ON join_requests FROM mochi_app;
--> statement-breakpoint
GRANT UPDATE (status, decided_at) ON join_requests TO mochi_app;
