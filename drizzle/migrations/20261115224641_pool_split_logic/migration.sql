-- ============================================================================
-- Custom migration: gift pool split, leaving, contributor names for the owner
-- ============================================================================
-- Split model (decided):
--   * gift_pools.split_mode = 'auto'   -> the database keeps an equal split.
--     n members get trunc(100/n, 2) each; the ORGANIZER takes the remainder,
--     so the total is exactly 100 (3 members: 33.33 + 33.33 + 33.34).
--   * 'manual' -> only the organizer sets the shares. A new member starts with
--     share_percentage = NULL (not assigned yet); a leaving member's share is
--     simply freed (the total may be < 100).
--   * Editing any share by hand switches an auto pool to manual. Switching the
--     pool back to 'auto' discards the manual shares (equal split again).
--   * Members never change shares; only the organizer does.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Total <= 100: checked at COMMIT (deferred), so a rebalance can pass
--    through intermediate states. The pool row is locked so that two
--    concurrent transactions cannot both pass the check.
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_gift_contributions_check_total ON gift_contributions;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION gift_contributions_check_total() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_total numeric;
BEGIN
    PERFORM 1 FROM gift_pools WHERE id = NEW.pool_id FOR UPDATE;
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

CREATE CONSTRAINT TRIGGER trg_gift_contributions_check_total
    AFTER INSERT OR UPDATE OF share_percentage, pool_id ON gift_contributions
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION gift_contributions_check_total();
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 2. Equal split (internal: only triggers call it, not granted to any role)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rebalance_pool_equal(p_pool uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_org uuid;
    v_n int;
    v_base numeric;
    v_holder uuid;
BEGIN
    SELECT organizer_id INTO v_org FROM gift_pools WHERE id = p_pool FOR UPDATE;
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

-- A member joined or left an auto pool: equal split again.
CREATE OR REPLACE FUNCTION trg_contributions_rebalance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_pool uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.pool_id ELSE NEW.pool_id END;
    v_mode pool_split_mode;
BEGIN
    SELECT split_mode INTO v_mode FROM gift_pools WHERE id = v_pool;
    IF v_mode = 'auto' THEN
        PERFORM rebalance_pool_equal(v_pool);
    END IF;
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_gift_contributions_rebalance
    AFTER INSERT OR DELETE ON gift_contributions
    FOR EACH ROW EXECUTE FUNCTION trg_contributions_rebalance();
--> statement-breakpoint

-- The pool switched to auto, or the organizer changed (the remainder moves).
CREATE OR REPLACE FUNCTION trg_pool_split_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NEW.split_mode = 'auto'
       AND (OLD.split_mode IS DISTINCT FROM NEW.split_mode
            OR OLD.organizer_id IS DISTINCT FROM NEW.organizer_id) THEN
        PERFORM rebalance_pool_equal(NEW.id);
    END IF;
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_gift_pools_split_changed
    AFTER UPDATE OF organizer_id, split_mode ON gift_pools
    FOR EACH ROW EXECUTE FUNCTION trg_pool_split_changed();
--> statement-breakpoint

-- A share edited by hand (trigger depth 1 = not made by the rebalance itself)
-- switches an auto pool to manual: from then on only the organizer decides.
CREATE OR REPLACE FUNCTION trg_contribution_manual_edit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    IF pg_trigger_depth() = 1
       AND NEW.share_percentage IS DISTINCT FROM OLD.share_percentage THEN
        UPDATE gift_pools SET split_mode = 'manual'
        WHERE id = NEW.pool_id AND split_mode = 'auto';
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_gift_contributions_manual_edit
    BEFORE UPDATE OF share_percentage ON gift_contributions
    FOR EACH ROW EXECUTE FUNCTION trg_contribution_manual_edit();
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 3. Who may change shares: only the organizer. A member inserts only their
--    own row, without a share (auto: the trigger assigns it; manual: stays
--    NULL until the organizer sets it).
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS gift_contributions_insert ON gift_contributions;
--> statement-breakpoint
CREATE POLICY gift_contributions_insert ON gift_contributions FOR INSERT
    WITH CHECK (
        contributor_id = current_app_user_id()
        AND can_join_pool(pool_id)
        AND share_percentage IS NULL
    );
--> statement-breakpoint

DROP POLICY IF EXISTS gift_contributions_update ON gift_contributions;
--> statement-breakpoint
CREATE POLICY gift_contributions_update ON gift_contributions FOR UPDATE
    USING (is_pool_organizer(pool_id))
    WITH CHECK (is_pool_organizer(pool_id));
--> statement-breakpoint

-- The organizer may only set shares/status: not re-assign a row to another
-- user (that would make someone a member without their consent).
REVOKE UPDATE ON gift_contributions FROM mochi_app;
--> statement-breakpoint
GRANT UPDATE (share_percentage, status) ON gift_contributions TO mochi_app;
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 4. Leaving
-- ----------------------------------------------------------------------------

-- Leave a pool. The organizer cannot leave while others remain (transfer the
-- role first); a sole organizer leaving dissolves the pool and frees the item.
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

    SELECT count(*) INTO v_members FROM gift_contributions WHERE pool_id = p_pool;

    IF v_org = v_user THEN
        IF v_members > 1 THEN
            RAISE EXCEPTION 'transfer the organizer role first' USING ERRCODE = 'P0001';
        END IF;
        UPDATE reservations SET status = 'cancelled', cancelled_at = now()
        WHERE id = v_res AND status = 'active';
        DELETE FROM gift_pools WHERE id = p_pool;      -- cascades members and requests
    ELSE
        DELETE FROM gift_contributions WHERE pool_id = p_pool AND contributor_id = v_user;
        DELETE FROM join_requests WHERE pool_id = p_pool AND user_id = v_user;
    END IF;
END;
$$;
--> statement-breakpoint

-- Leave a list: drops the caller's pool memberships and requests on it, then
-- the share itself. Blocked while the caller organizes an active pool there.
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
      AND i.list_id = p_list AND c.contributor_id = v_user;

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

-- ----------------------------------------------------------------------------
-- 5. mark_item_received: the owner learns WHO contributed, never the split
-- ----------------------------------------------------------------------------
-- The names go into the owner-safe event, sorted alphabetically (not by join
-- time, which would leak the order of events). Deliberately no "gifted" gate:
-- an owner who marks an item received early to peek loses the item from the
-- list for good, which is the agreed price.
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

    SELECT COALESCE(jsonb_agg(x.name ORDER BY x.name), '[]'::jsonb) INTO v_names
    FROM (
        SELECT DISTINCT u.display_name AS name
        FROM reservations r
        JOIN gift_pools p ON p.reservation_id = r.id
        JOIN gift_contributions c ON c.pool_id = p.id
        JOIN users u ON u.id = c.contributor_id
        WHERE r.item_id = p_item AND r.status = 'active'
    ) x;

    UPDATE list_items
    SET is_cleared = true, cleared_at = now(), updated_at = now()
    WHERE id = p_item AND NOT is_cleared;

    UPDATE reservations SET status = 'fulfilled'
    WHERE item_id = p_item AND status = 'active';

    INSERT INTO activity_events (list_id, actor_id, item_id, event_type, visibility_scope, metadata)
    VALUES (v_list, v_user, p_item, 'item_received', 'owner_safe',
            jsonb_build_object('contributors', v_names));
END;
$$;
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 6. Function privileges
-- ----------------------------------------------------------------------------
-- Future functions are not executable by PUBLIC unless granted explicitly.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
--> statement-breakpoint

REVOKE EXECUTE ON FUNCTION
    leave_pool(uuid), leave_list(uuid), rebalance_pool_equal(uuid),
    trg_contributions_rebalance(), trg_pool_split_changed(), trg_contribution_manual_edit()
FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION leave_pool(uuid), leave_list(uuid) TO mochi_app;
