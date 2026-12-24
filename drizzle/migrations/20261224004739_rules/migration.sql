-- Everything Drizzle cannot generate from schema.ts: functions, row level security,
-- the view, triggers and privileges. Runs as `mochi_owner` (schema owner, NOT a
-- superuser, no BYPASSRLS).
--
-- Design notes
--   * Tables use ENABLE (not FORCE) ROW LEVEL SECURITY. The table owner is
--     therefore exempt, and SECURITY DEFINER functions owned by `mochi_owner`
--     read the base tables without RLS. This breaks the policy recursion
--     (lists <-> list_shares, gift_pools <-> gift_contributions/join_requests).
--     `mochi_app` owns nothing, so RLS always applies to it.
--   * Every helper reads the caller from current_app_user_id(); the backend
--     must run set_config('app.current_user_id', '<uuid>', true) at the start
--     of every request-scoped transaction (see src/lib/db/context.ts).
--   * OWNER BLINDNESS: every "guest" helper explicitly excludes the list owner,
--     so the owner can never read reservations, pools or contributions even if
--     a list_shares row for them were to exist.

-- ============================================================================
-- Functions are not executable by PUBLIC: every right is granted at the end
-- ============================================================================

ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
--> statement-breakpoint
-- ============================================================================
-- Helpers used by the policies
-- ============================================================================

-- The signed-in user of this transaction, set by withUserContext().
CREATE FUNCTION current_app_user_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$
    SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid;
$$;
--> statement-breakpoint
-- The caller owns the list.
CREATE FUNCTION is_list_owner(p_list uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM lists l
        WHERE l.id = p_list AND l.owner_id = current_app_user_id()
    );
$$;
--> statement-breakpoint
-- The caller is an accepted NON-OWNER guest of the list.
CREATE FUNCTION is_list_guest(p_list uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM list_shares s
        JOIN lists l ON l.id = s.list_id
        WHERE s.list_id = p_list
          AND s.user_id = current_app_user_id()
          AND s.status = 'accepted'
          AND l.owner_id <> current_app_user_id()
    );
$$;
--> statement-breakpoint
CREATE FUNCTION is_item_guest(p_item uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM list_items i
        WHERE i.id = p_item AND is_list_guest(i.list_id)
    );
$$;
--> statement-breakpoint
-- The caller may reserve this item: accepted non-owner guest with can_reserve,
-- item not cleared.
CREATE FUNCTION can_reserve_item(p_item uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM list_items i
        JOIN lists l ON l.id = i.list_id
        JOIN list_shares s ON s.list_id = i.list_id
        WHERE i.id = p_item
          AND NOT i.is_cleared
          AND s.user_id = current_app_user_id()
          AND s.status = 'accepted'
          AND s.can_reserve
          AND l.owner_id <> current_app_user_id()
    );
$$;
--> statement-breakpoint
CREATE FUNCTION is_reservation_guest(p_reservation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM reservations r
        WHERE r.id = p_reservation AND is_item_guest(r.item_id)
    );
$$;
--> statement-breakpoint
-- The caller is a guest of the list the pool belongs to.
CREATE FUNCTION is_pool_guest(p_pool uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM gift_pools p
        JOIN reservations r ON r.id = p.reservation_id
        WHERE p.id = p_pool AND is_item_guest(r.item_id)
    );
$$;
--> statement-breakpoint
-- The organizer of a finished gift has nothing left to organize.
CREATE FUNCTION is_pool_organizer(p_pool uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM gift_pools p
        JOIN reservations r ON r.id = p.reservation_id
        WHERE p.id = p_pool AND p.organizer_id = current_app_user_id() AND r.status = 'active'
    );
$$;
--> statement-breakpoint
-- p_user has a contribution row in the pool. Only answers for pool guests, so
-- the function cannot be used to probe pools the caller has no access to.
CREATE FUNCTION is_pool_member(p_pool uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT is_pool_guest(p_pool) AND EXISTS (
        SELECT 1 FROM gift_contributions c
        WHERE c.pool_id = p_pool AND c.contributor_id = p_user
    );
$$;
--> statement-breakpoint
-- The caller may add their own contribution: guest of the list and the pool is
-- open, or they are the organizer, or their join request was approved. A finished
-- gift (reservation 'fulfilled') is history: nobody joins it, nobody leaves it,
-- and its members keep seeing each other's names.
CREATE FUNCTION can_join_pool(p_pool uuid) RETURNS boolean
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
-- ============================================================================
-- Row level security (ENABLE, not FORCE: the SECURITY DEFINER functions rely on the owner's exemption)
-- ============================================================================

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE verifications ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE lists ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE list_items ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE list_shares ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE gift_pools ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE join_requests ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE gift_contributions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE activity_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE notices ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A user sees their OWN full profile row. For anyone connected through a shared
-- list they see only id + display_name, through `user_public_profiles` (below).
CREATE POLICY users_select_self ON users FOR SELECT
    USING (id = current_app_user_id());
--> statement-breakpoint
CREATE POLICY users_update_self ON users FOR UPDATE
    USING (id = current_app_user_id())
    WITH CHECK (id = current_app_user_id());
--> statement-breakpoint
-- Sign-up and linking are done by Better Auth through the `mochi_auth` role,
-- which has no user context before the user exists, so it gets a policy of its
-- own. `mochi_app` has no INSERT privilege on users at all.
CREATE POLICY users_auth ON users TO mochi_auth USING (true) WITH CHECK (true);
--> statement-breakpoint
-- ---- Better Auth tables ----
-- Only `mochi_auth` has any privilege on these tables; the policy is a second
-- line of defence (mochi_app would see zero rows even if a GRANT slipped in).
CREATE POLICY sessions_auth ON sessions TO mochi_auth USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY accounts_auth ON accounts TO mochi_auth USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY verifications_auth ON verifications TO mochi_auth USING (true) WITH CHECK (true);
--> statement-breakpoint
-- ---- lists ----
CREATE POLICY lists_select ON lists FOR SELECT
    USING (owner_id = current_app_user_id() OR is_list_guest(id));
--> statement-breakpoint
CREATE POLICY lists_insert ON lists FOR INSERT
    WITH CHECK (owner_id = current_app_user_id());
--> statement-breakpoint
CREATE POLICY lists_update ON lists FOR UPDATE
    USING (owner_id = current_app_user_id())
    WITH CHECK (owner_id = current_app_user_id());
--> statement-breakpoint
CREATE POLICY lists_delete ON lists FOR DELETE
    USING (owner_id = current_app_user_id());
--> statement-breakpoint
-- ---- list_items ----
CREATE POLICY list_items_select ON list_items FOR SELECT
    USING (is_list_owner(list_id) OR is_list_guest(list_id));
--> statement-breakpoint
CREATE POLICY list_items_insert ON list_items FOR INSERT
    WITH CHECK (is_list_owner(list_id));
--> statement-breakpoint
-- A received gift is history: the owner can neither change its wish nor delete
-- it (the cascade would take the gift pool with it). Deleting the whole list
-- still cascades. mark_item_received() is SECURITY DEFINER and not affected.
CREATE POLICY list_items_update ON list_items FOR UPDATE
    USING (is_list_owner(list_id) AND NOT is_cleared)
    WITH CHECK (is_list_owner(list_id));
--> statement-breakpoint
CREATE POLICY list_items_delete ON list_items FOR DELETE
    USING (is_list_owner(list_id) AND NOT is_cleared);
--> statement-breakpoint
-- ---- list_shares ----
-- Visible to the owner (manage links/guests) and to the user a row belongs to.
-- The owner may only create UNCLAIMED, pending rows (links / email invites);
-- claiming happens through accept_share_token(), never by direct UPDATE.
CREATE POLICY list_shares_select ON list_shares FOR SELECT
    USING (user_id = current_app_user_id() OR is_list_owner(list_id));
--> statement-breakpoint
CREATE POLICY list_shares_insert ON list_shares FOR INSERT
    WITH CHECK (is_list_owner(list_id) AND user_id IS NULL AND status = 'pending');
--> statement-breakpoint
CREATE POLICY list_shares_update ON list_shares FOR UPDATE
    USING (is_list_owner(list_id))
    WITH CHECK (is_list_owner(list_id));
--> statement-breakpoint
CREATE POLICY list_shares_delete ON list_shares FOR DELETE
    USING (is_list_owner(list_id));
--> statement-breakpoint
-- ---- reservations ----
-- CORE INVARIANT: the owner never sees a reservation row. Only accepted
-- non-owner guests do (is_item_guest excludes the owner).
CREATE POLICY reservations_select ON reservations FOR SELECT
    USING (is_item_guest(item_id));
--> statement-breakpoint
-- Reservations change only through leave_pool / mark_item_received / remove_list_member.
CREATE POLICY reservations_insert ON reservations FOR INSERT
    WITH CHECK (reserved_by = current_app_user_id() AND can_reserve_item(item_id));
--> statement-breakpoint
-- ---- gift_pools ----
-- Every accepted guest sees that an item is reserved, its pool and join mode.
CREATE POLICY gift_pools_select ON gift_pools FOR SELECT
    USING (is_reservation_guest(reservation_id));
--> statement-breakpoint
CREATE POLICY gift_pools_insert ON gift_pools FOR INSERT
    WITH CHECK (
        organizer_id = current_app_user_id()
        AND is_reservation_guest(reservation_id)
        AND EXISTS (
            SELECT 1 FROM reservations r
            WHERE r.id = reservation_id AND r.reserved_by = current_app_user_id()
        )
    );
--> statement-breakpoint
-- Organizer role is transferable: the new organizer must already be a member.
CREATE POLICY gift_pools_update ON gift_pools FOR UPDATE
    USING (is_pool_organizer(id))
    WITH CHECK (is_pool_member(id, organizer_id));
--> statement-breakpoint
-- ---- join_requests ----
CREATE POLICY join_requests_select ON join_requests FOR SELECT
    USING (user_id = current_app_user_id() OR is_pool_organizer(pool_id));
--> statement-breakpoint
-- Only the organizer decides a request, and a new request is always 'pending'.
CREATE POLICY join_requests_insert ON join_requests FOR INSERT
    WITH CHECK (user_id = current_app_user_id() AND status = 'pending' AND is_pool_guest(pool_id));
--> statement-breakpoint
CREATE POLICY join_requests_update ON join_requests FOR UPDATE
    USING (is_pool_organizer(pool_id))
    WITH CHECK (is_pool_organizer(pool_id));
--> statement-breakpoint
-- Only the organizer changes shares. A member inserts only their own row, without
-- a share (auto: a trigger assigns it; manual: stays NULL until the organizer sets it).
CREATE POLICY gift_contributions_insert ON gift_contributions FOR INSERT
    WITH CHECK (
        contributor_id = current_app_user_id()
        AND can_join_pool(pool_id)
        AND share_percentage IS NULL
    );
--> statement-breakpoint
CREATE POLICY gift_contributions_update ON gift_contributions FOR UPDATE
    USING (is_pool_organizer(pool_id))
    WITH CHECK (is_pool_organizer(pool_id));
--> statement-breakpoint
-- Members see the pool's members and shares. Your own share stays yours to read
-- (export) after you leave the list.
CREATE POLICY gift_contributions_select ON gift_contributions FOR SELECT
    USING (contributor_id = current_app_user_id() OR is_pool_member(pool_id, current_app_user_id()));
--> statement-breakpoint
-- Who reads what:
--   owner        'owner_safe' events of the own list, never anything about a gift
--   list guest   'owner_safe', plus that a wish was reserved or is free again (the app shows no name)
--   pool member  who joined or left THAT pool (metadata.poolId: a later pool on the same wish
--                must not show who was in an earlier one)
CREATE POLICY activity_events_select ON activity_events FOR SELECT
    USING (
        (is_list_owner(list_id) AND visibility_scope = 'owner_safe')
        OR (is_list_guest(list_id) AND (
            visibility_scope = 'owner_safe'
            OR event_type IN ('item_reserved', 'item_released')
            OR is_pool_member((metadata ->> 'poolId')::uuid, current_app_user_id())
        ))
    );
--> statement-breakpoint
CREATE POLICY notices_select ON notices FOR SELECT
    USING (user_id = current_app_user_id() AND created_at > now() - interval '30 days');
--> statement-breakpoint
-- id + display_name of the caller, of people connected through a shared list and of
-- people who shared a gift pool with them (they may have left the list since).
-- The view is owned by `mochi_owner`, which is exempt from RLS, so it can look beyond
-- the caller's own row while its WHERE clause does the filtering. UI that names
-- other users must read this view, never `users`.
CREATE VIEW user_public_profiles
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
COMMENT ON VIEW user_public_profiles IS
    'id + display_name of the caller and of users connected via a shared list or gift. '
    'Use this, not the users table, whenever the UI names another user.';
--> statement-breakpoint
-- ============================================================================
-- Rules that constraints cannot express
-- ============================================================================

-- The list owner can never be a member (guest) of their own list: that would
-- make them a "guest" and defeat owner blindness.
CREATE FUNCTION list_shares_no_owner_member() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NEW.user_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM lists l WHERE l.id = NEW.list_id AND l.owner_id = NEW.user_id
    ) THEN
        RAISE EXCEPTION 'the list owner cannot be a guest of their own list'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_list_shares_no_owner_member
    BEFORE INSERT OR UPDATE OF user_id, list_id ON list_shares
    FOR EACH ROW EXECUTE FUNCTION list_shares_no_owner_member();
--> statement-breakpoint
-- A policy is checked against the state at the start of the statement. These
-- triggers lock what it depended on and look again: the person is still on the
-- list (they may be leaving or being removed), the item is still open and the
-- gift not finished. AFTER INSERT: callers without the right are still turned
-- away by RLS first.
-- Lock order everywhere: the lists row, the list_shares row, then pool, then reservation.
CREATE FUNCTION require_list_member(p_list uuid, p_user uuid) RETURNS void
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
CREATE FUNCTION reservations_still_allowed() RETURNS trigger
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
CREATE FUNCTION pool_entry_still_allowed() RETURNS trigger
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
CREATE FUNCTION gift_pools_organizer_is_member() RETURNS trigger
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
-- ============================================================================
-- Cost split of a gift pool
--   * gift_pools.split_mode = 'auto': the database keeps an equal split. n members
--     get trunc(100/n, 2) each and the ORGANIZER takes the remainder, so the total
--     is exactly 100 (3 members: 33.33 + 33.33 + 33.34).
--   * 'manual': only the organizer sets the shares. A new member starts with NULL,
--     a leaving member's share is freed (the total may be under 100).
--   * Editing a share by hand switches an auto pool to manual; switching back to
--     'auto' discards the manual shares. Members never change shares.
-- ============================================================================

-- The shares of a pool add up to at most 100, checked at commit (an edit may pass
-- through intermediate states). The pool row is locked so that two transactions
-- cannot both pass. FOR NO KEY UPDATE, not FOR UPDATE: the foreign key check of a
-- new contribution holds KEY SHARE on the pool, and two joins would wait for each other.
CREATE FUNCTION gift_contributions_check_total() RETURNS trigger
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
CREATE CONSTRAINT TRIGGER trg_gift_contributions_check_total
    AFTER INSERT OR UPDATE OF share_percentage, pool_id ON gift_contributions
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION gift_contributions_check_total();
--> statement-breakpoint
-- Equal split: trunc(100/n, 2) each, the organizer takes the remainder.
-- Internal: only triggers call it.
CREATE FUNCTION rebalance_pool_equal(p_pool uuid) RETURNS void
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
-- A member joined or left an auto pool: equal split again.
CREATE FUNCTION trg_contributions_rebalance() RETURNS trigger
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
CREATE FUNCTION trg_pool_split_changed() RETURNS trigger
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
CREATE FUNCTION trg_contribution_manual_edit() RETURNS trigger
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
-- ============================================================================
-- Activity feed: events are written here and by the functions below, never by the app
-- ============================================================================

-- A person who leaves is no longer visible to the owner, so the name is kept with the event.
CREATE FUNCTION activity_keep_name() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    NEW.metadata := NEW.metadata || jsonb_build_object('name', (SELECT display_name FROM users WHERE id = NEW.actor_id));
    RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_activity_events_keep_name
    BEFORE INSERT ON activity_events
    FOR EACH ROW WHEN (NEW.event_type IN ('guest_joined', 'guest_left'))
    EXECUTE FUNCTION activity_keep_name();
--> statement-breakpoint
CREATE FUNCTION activity_item_added() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    INSERT INTO activity_events (list_id, actor_id, item_id, event_type, visibility_scope)
    SELECT NEW.list_id, owner_id, NEW.id, 'item_added', 'owner_safe' FROM lists WHERE id = NEW.list_id;
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_list_items_activity
    AFTER INSERT ON list_items
    FOR EACH ROW EXECUTE FUNCTION activity_item_added();
--> statement-breakpoint
-- 'fulfilled' is not news here: mark_item_received writes 'item_received'.
CREATE FUNCTION activity_reservation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    INSERT INTO activity_events (list_id, actor_id, item_id, event_type, visibility_scope)
    SELECT i.list_id,
           CASE WHEN TG_OP = 'INSERT' THEN NEW.reserved_by ELSE current_app_user_id() END,
           i.id,
           CASE WHEN TG_OP = 'INSERT' THEN 'item_reserved' ELSE 'item_released' END,
           'guest_only'
    FROM list_items i WHERE i.id = NEW.item_id;
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_reservations_activity_new
    AFTER INSERT ON reservations
    FOR EACH ROW WHEN (NEW.status = 'active')
    EXECUTE FUNCTION activity_reservation();
--> statement-breakpoint
CREATE TRIGGER trg_reservations_activity_released
    AFTER UPDATE OF status ON reservations
    FOR EACH ROW WHEN (OLD.status = 'active' AND NEW.status = 'cancelled')
    EXECUTE FUNCTION activity_reservation();
--> statement-breakpoint
-- The reserver's own first entry is part of the reservation. When the whole pool is
-- deleted (dissolved, wish or list deleted) the pool row is already gone: no event.
CREATE FUNCTION activity_pool_member() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_pool uuid;
    v_user uuid;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_pool := NEW.pool_id;
        v_user := NEW.contributor_id;
    ELSE
        v_pool := OLD.pool_id;
        v_user := OLD.contributor_id;
    END IF;
    INSERT INTO activity_events (list_id, actor_id, item_id, event_type, visibility_scope, metadata)
    SELECT i.list_id,
           (SELECT id FROM users WHERE id = v_user),
           i.id,
           CASE WHEN TG_OP = 'INSERT' THEN 'pool_joined' ELSE 'pool_left' END,
           'guest_only',
           jsonb_build_object('poolId', p.id)
    FROM gift_pools p
    JOIN reservations r ON r.id = p.reservation_id
    JOIN list_items i ON i.id = r.item_id
    WHERE p.id = v_pool AND r.status = 'active' AND NOT (TG_OP = 'INSERT' AND p.organizer_id = v_user);
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_gift_contributions_activity
    AFTER INSERT OR DELETE ON gift_contributions
    FOR EACH ROW EXECUTE FUNCTION activity_pool_member();
--> statement-breakpoint
-- ============================================================================
-- Personal notices and their e-mail queue
-- ============================================================================

-- there is no scheduler: old notices go when new ones come
CREATE FUNCTION notices_expire() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    DELETE FROM notices WHERE created_at < now() - interval '30 days';
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_notices_expire
    BEFORE INSERT ON notices
    FOR EACH STATEMENT EXECUTE FUNCTION notices_expire();
--> statement-breakpoint
-- A request goes to the organizer, the answer to the one who asked.
CREATE FUNCTION notice_join_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    INSERT INTO notices (user_id, kind, actor_id, list_id, list_title, item_name)
    SELECT CASE WHEN TG_OP = 'INSERT' THEN p.organizer_id ELSE NEW.user_id END,
           CASE WHEN TG_OP = 'INSERT' THEN 'join_requested' ELSE 'join_' || NEW.status::text END,
           CASE WHEN TG_OP = 'INSERT' THEN NEW.user_id ELSE current_app_user_id() END,
           l.id, l.title, i.name
    FROM gift_pools p
    JOIN reservations r ON r.id = p.reservation_id
    JOIN list_items i ON i.id = r.item_id
    JOIN lists l ON l.id = i.list_id
    WHERE p.id = NEW.pool_id;
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_join_requests_notice_new
    AFTER INSERT ON join_requests
    FOR EACH ROW EXECUTE FUNCTION notice_join_request();
--> statement-breakpoint
CREATE TRIGGER trg_join_requests_notice_decided
    AFTER UPDATE OF status ON join_requests
    FOR EACH ROW WHEN (OLD.status = 'pending' AND NEW.status <> 'pending')
    EXECUTE FUNCTION notice_join_request();
--> statement-breakpoint
-- The owner removes one wish. When the whole list goes, `lists` no longer has
-- the row at this point, so nothing is written here (see notice_list_deleted).
CREATE FUNCTION notice_wish_removed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    -- waits for a join or leave in flight; a new reservation cannot start, the wish is locked
    PERFORM 1 FROM gift_pools p JOIN reservations r ON r.id = p.reservation_id
    WHERE r.item_id = OLD.id ORDER BY p.id FOR UPDATE OF p;

    INSERT INTO notices (user_id, kind, list_id, list_title, item_name, share)
    SELECT c.contributor_id, 'wish_removed', l.id, l.title, OLD.name, c.share_percentage
    FROM lists l
    JOIN reservations r ON r.item_id = OLD.id AND r.status = 'active'
    JOIN gift_pools p ON p.reservation_id = r.id
    JOIN gift_contributions c ON c.pool_id = p.id
    WHERE l.id = OLD.list_id;
    RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_list_items_notice_removed
    BEFORE DELETE ON list_items
    FOR EACH ROW EXECUTE FUNCTION notice_wish_removed();
--> statement-breakpoint
-- The owner changed what a gift is being collected for (name, price or link):
-- its members hear about it in their feed. One notice per wish, the newest.
CREATE FUNCTION notice_wish_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    DELETE FROM notices n
    USING reservations r, gift_pools p, gift_contributions c
    WHERE r.item_id = NEW.id AND r.status = 'active' AND p.reservation_id = r.id AND c.pool_id = p.id
      AND n.user_id = c.contributor_id AND n.kind = 'wish_changed' AND n.item_id = NEW.id;

    INSERT INTO notices (user_id, kind, list_id, item_id, list_title, item_name)
    SELECT c.contributor_id, 'wish_changed', l.id, NEW.id, l.title, NEW.name
    FROM lists l
    JOIN reservations r ON r.item_id = NEW.id AND r.status = 'active'
    JOIN gift_pools p ON p.reservation_id = r.id
    JOIN gift_contributions c ON c.pool_id = p.id
    -- not an erased account; the lock makes an erasure in flight wait for this row
    JOIN users u ON u.id = c.contributor_id AND u.email_verified
    WHERE l.id = NEW.list_id
    FOR KEY SHARE OF u;
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_list_items_notice_changed
    AFTER UPDATE OF name, price, url ON list_items
    FOR EACH ROW WHEN (ROW(OLD.name, OLD.price, OLD.url) IS DISTINCT FROM ROW(NEW.name, NEW.price, NEW.url))
    EXECUTE FUNCTION notice_wish_changed();
--> statement-breakpoint
-- Running and finished gifts: afterwards nothing else says who had which share.
CREATE FUNCTION notice_list_deleted() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM 1 FROM list_items WHERE list_id = OLD.id ORDER BY id FOR UPDATE;
    PERFORM 1 FROM gift_pools p
    JOIN reservations r ON r.id = p.reservation_id
    JOIN list_items i ON i.id = r.item_id
    WHERE i.list_id = OLD.id ORDER BY p.id FOR UPDATE OF p;

    INSERT INTO notices (user_id, kind, list_title, item_name, share)
    SELECT c.contributor_id, 'list_deleted', OLD.title, i.name, c.share_percentage
    FROM list_items i
    JOIN reservations r ON r.item_id = i.id AND r.status IN ('active', 'fulfilled')
    JOIN gift_pools p ON p.reservation_id = r.id
    JOIN gift_contributions c ON c.pool_id = p.id
    -- not an erased account; the lock makes an erasure in flight wait for these rows
    JOIN users u ON u.id = c.contributor_id AND u.email_verified
    WHERE i.list_id = OLD.id
    FOR KEY SHARE OF u;
    RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_lists_notice_deleted
    BEFORE DELETE ON lists
    FOR EACH ROW EXECUTE FUNCTION notice_list_deleted();
--> statement-breakpoint
-- The mail queue. Only the role that knows e-mail addresses may take from it; a
-- notice is handed out once.
CREATE FUNCTION take_notice_mails() RETURNS TABLE (email text, list_title text, item_name text, share numeric)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    UPDATE notices n SET mailed_at = now()
    FROM users u
    WHERE u.id = n.user_id AND n.kind = 'list_deleted' AND n.mailed_at IS NULL
    RETURNING u.email, n.list_title, n.item_name, n.share;
$$;
--> statement-breakpoint
-- ============================================================================
-- Anonymous view of a share link: no reservation data, ever
-- ============================================================================

-- One list by its link token. NO reservation data: the owner holds their own
-- links and could otherwise open one while logged out to read it.
CREATE FUNCTION guest_view_list_by_token(p_token text)
RETURNS TABLE (list_id uuid, title text, description text, owner_display_name text, event_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT l.id, l.title, l.description, u.display_name, l.event_date
    FROM list_shares s
    JOIN lists l ON l.id = s.list_id
    JOIN users u ON u.id = l.owner_id
    WHERE s.token = p_token AND s.user_id IS NULL AND s.status = 'pending';
$$;
--> statement-breakpoint
-- Its open wishes, the more wanted first, like the signed-in views.
CREATE FUNCTION guest_view_items_by_token(p_token text)
RETURNS TABLE (
    id uuid, name text, description text, url text, image_url text,
    price numeric, priority smallint, icon text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT i.id, i.name, i.description, i.url, i.image_url, i.price, i.priority, i.icon
    FROM list_shares s
    JOIN list_items i ON i.list_id = s.list_id
    WHERE s.token = p_token AND s.user_id IS NULL AND s.status = 'pending'
      AND NOT i.is_cleared
    ORDER BY i.priority DESC NULLS LAST, i.created_at, i.id;
$$;
--> statement-breakpoint
-- ============================================================================
-- What the app calls
-- ============================================================================

-- Claim a share token as the logged-in user and return the list id.
--   * link row (no invited_email): stays pending and reusable; the caller gets
--     their own accepted membership row.
--   * email invite: the row itself is claimed (single use).
-- The list owner cannot join their own list; a user whose access was revoked
-- cannot rejoin through a link.
CREATE FUNCTION accept_share_token(p_token text) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user uuid := current_app_user_id();
    v_share list_shares%ROWTYPE;
    v_existing list_shares%ROWTYPE;
    v_email text;
BEGIN
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'authentication required' USING ERRCODE = '28000';
    END IF;

    SELECT * INTO v_share FROM list_shares
    WHERE token = p_token AND user_id IS NULL AND status = 'pending'
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'invalid share token' USING ERRCODE = 'P0002';
    END IF;

    -- A targeted (e-mail) invitation can only be accepted by the invited
    -- address. Better Auth only creates users with a verified e-mail. The error
    -- is the generic one so it does not reveal that the token exists.
    IF v_share.invited_email IS NOT NULL THEN
        SELECT lower(email) INTO v_email FROM users WHERE id = v_user;
        IF v_email IS DISTINCT FROM lower(v_share.invited_email) THEN
            RAISE EXCEPTION 'invalid share token' USING ERRCODE = 'P0002';
        END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM lists WHERE id = v_share.list_id AND owner_id = v_user) THEN
        RAISE EXCEPTION 'owner of the list' USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_existing FROM list_shares
    WHERE list_id = v_share.list_id AND user_id = v_user;
    IF FOUND THEN
        IF v_existing.status = 'accepted' THEN
            RETURN v_share.list_id;           -- idempotent
        END IF;
        RAISE EXCEPTION 'invalid share token' USING ERRCODE = 'P0002';
    END IF;

    IF v_share.invited_email IS NULL THEN
        INSERT INTO list_shares (list_id, token, user_id, status, can_reserve, accepted_at)
        VALUES (
            v_share.list_id,
            replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
            v_user, 'accepted', v_share.can_reserve, now()
        );
    ELSE
        UPDATE list_shares
        SET user_id = v_user, status = 'accepted', accepted_at = now()
        WHERE id = v_share.id;
    END IF;

    INSERT INTO activity_events (list_id, actor_id, event_type, visibility_scope)
    VALUES (v_share.list_id, v_user, 'guest_joined', 'owner_safe');

    RETURN v_share.list_id;
END;
$$;
--> statement-breakpoint
-- E-mail invitations. The address, the daily limit and the row are one step, so
-- the application cannot send without being counted.
CREATE FUNCTION invite_by_email(p_list uuid, p_email text, p_token text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user uuid := current_app_user_id();
    v_email text := lower(p_email);
    v_sent int;
    v_token text;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM lists WHERE id = p_list AND owner_id = v_user) THEN
        RAISE EXCEPTION 'You are not allowed to do that.' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM users WHERE id = v_user AND lower(email) = v_email) THEN
        RAISE EXCEPTION 'That is your own address.' USING ERRCODE = 'P0001';
    END IF;

    -- the sends of the last 24 hours plus this one; the update locks the user row, so
    -- requests at the same moment go one by one
    UPDATE users SET
        invites_at = array_append(
            ARRAY(SELECT t FROM unnest(invites_at) t WHERE t > now() - interval '24 hours'), now())
    WHERE id = v_user
    RETURNING cardinality(invites_at) INTO v_sent;
    IF v_sent > 20 THEN
        RAISE EXCEPTION 'You can send 20 invitations in 24 hours. Try again later.' USING ERRCODE = 'P0001';
    END IF;

    -- whether the address belongs to somebody on the list is deliberately not looked at
    SELECT token INTO v_token FROM list_shares
    WHERE list_id = p_list AND user_id IS NULL AND status = 'pending' AND lower(invited_email) = v_email
    ORDER BY created_at, id LIMIT 1;
    IF NOT FOUND THEN
        INSERT INTO list_shares (list_id, token, invited_email) VALUES (p_list, p_token, v_email);
        v_token := p_token;
    END IF;
    RETURN v_token;
END;
$$;
--> statement-breakpoint
-- For the invitation page: it has to say that one particular address is needed.
CREATE FUNCTION is_invitation_token(p_token text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM list_shares
        WHERE token = p_token AND user_id IS NULL AND status = 'pending' AND invited_email IS NOT NULL
    );
$$;
--> statement-breakpoint
-- Leave a pool. The organizer cannot leave while others remain (transfer the
-- role first); a sole organizer leaving dissolves the pool and frees the item.
CREATE FUNCTION leave_pool(p_pool uuid) RETURNS void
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
-- Takes a person out of the running gifts of one list: the earliest other member
-- takes over, a gift held alone is freed. The caller holds their list_shares row.
-- Internal: not executable by any application role.
CREATE FUNCTION detach_from_gifts(p_list uuid, p_user uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_pool record;
    v_heir uuid;
BEGIN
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
END;
$$;
--> statement-breakpoint
-- Leaving a list frees the gifts held alone; a gift others joined must be handed over first.
CREATE FUNCTION leave_list(p_list uuid) RETURNS void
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
--> statement-breakpoint
-- The owner removes a person from the list. Returns nothing and reports the
-- same whether or not they had gifts, so the owner learns nothing. Their
-- share stays as 'revoked', so no link lets them back in.
CREATE FUNCTION remove_list_member(p_list uuid, p_user uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT is_list_owner(p_list) THEN
        RAISE EXCEPTION 'member not found' USING ERRCODE = 'P0002';
    END IF;
    -- the list before the membership, the order in which deleting a list takes them
    PERFORM 1 FROM lists WHERE id = p_list FOR KEY SHARE;
    -- waits for a reserve, join or leave of that person; later ones are refused
    PERFORM 1 FROM list_shares
    WHERE list_id = p_list AND user_id = p_user AND status = 'accepted'
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'member not found' USING ERRCODE = 'P0002';
    END IF;

    PERFORM detach_from_gifts(p_list, p_user);

    UPDATE list_shares SET status = 'revoked', revoked_at = now()
    WHERE list_id = p_list AND user_id = p_user;
END;
$$;
--> statement-breakpoint
-- The owner marks a wish as received; they cannot touch reservations under RLS, so
-- this is the controlled path. The contributors' names go into the owner-safe
-- event, sorted alphabetically (not by join time, which would leak the order of
-- events); the ids, in the same order, let account deletion find a name after a
-- rename. Deliberately no "gifted" gate: an owner who marks a wish received early
-- to peek loses it from the list for good, which is the agreed price.
-- Keep the order below: the wish is cleared FIRST (that waits for a reservation in
-- flight), and an already cleared wish changes nothing, so a second call cannot
-- wipe the contributors' names.
CREATE FUNCTION mark_item_received(p_item uuid) RETURNS void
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
--> statement-breakpoint
-- Erasing an account keeps the row as "Deleted user": finished gifts of others
-- still refer to it. Everything that identifies the person goes.
CREATE FUNCTION erase_my_account() RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user uuid := current_app_user_id();
    v_email text;
    v_list uuid;
    v_left uuid[] := '{}';
BEGIN
    SELECT email INTO v_email FROM users WHERE id = v_user;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'authentication required' USING ERRCODE = '28000';
    END IF;

    -- first: events of a list must not be updated and then deleted in one transaction
    DELETE FROM lists WHERE owner_id = v_user;

    FOR v_list IN
        SELECT list_id FROM list_shares WHERE user_id = v_user AND status = 'accepted' ORDER BY list_id
    LOOP
        -- the list before the membership, as in remove_list_member
        PERFORM 1 FROM lists WHERE id = v_list FOR KEY SHARE;
        PERFORM 1 FROM list_shares
        WHERE list_id = v_list AND user_id = v_user AND status = 'accepted'
        FOR UPDATE;
        IF FOUND THEN
            PERFORM detach_from_gifts(v_list, v_user);
            v_left := v_left || v_list;
        END IF;
    END LOOP;
    DELETE FROM list_shares WHERE user_id = v_user OR lower(invited_email) = lower(v_email);

    DELETE FROM sessions WHERE user_id = v_user;
    DELETE FROM accounts WHERE user_id = v_user;
    -- sign-in links asked for and not used yet hold the address
    DELETE FROM verifications WHERE strpos(lower(value), '"email":"' || lower(v_email) || '"') > 0;
    UPDATE users
    SET email = 'deleted-' || id || '@deleted.invalid', email_verified = false,
        display_name = 'Deleted user', image = NULL, updated_at = now()
    WHERE id = v_user;
    -- after the update above, which waits for a list deletion in flight and so sees its notices
    DELETE FROM notices WHERE user_id = v_user;

    -- after the rename, so the kept name is already the new one
    INSERT INTO activity_events (list_id, actor_id, event_type, visibility_scope)
    SELECT unnest(v_left), v_user, 'guest_left', 'owner_safe';

    -- names kept in older events
    UPDATE activity_events SET metadata = jsonb_set(metadata, '{name}', '"Deleted user"')
    WHERE actor_id = v_user AND metadata ? 'name';
    UPDATE activity_events e SET metadata = jsonb_set(e.metadata, '{contributors}', (
        SELECT jsonb_agg(CASE WHEN ids.v = to_jsonb(v_user) THEN '"Deleted user"'::jsonb ELSE names.v END ORDER BY ids.n)
        FROM jsonb_array_elements(e.metadata -> 'contributorIds') WITH ORDINALITY ids(v, n)
        JOIN jsonb_array_elements(e.metadata -> 'contributors') WITH ORDINALITY names(v, n) USING (n)))
    WHERE e.metadata -> 'contributorIds' @> to_jsonb(v_user);
END;
$$;
--> statement-breakpoint
-- ============================================================================
-- Privileges. The roles are created before the first migration (docker/postgres/init/01-roles.sh)
-- ============================================================================

GRANT USAGE ON SCHEMA public TO mochi_app, mochi_auth;
--> statement-breakpoint
-- new tables get nothing until a migration grants it
GRANT SELECT, INSERT, UPDATE, DELETE ON lists, list_items, list_shares TO mochi_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON reservations, gift_pools, join_requests, gift_contributions TO mochi_app;
--> statement-breakpoint
GRANT UPDATE (join_mode, split_mode, organizer_id) ON gift_pools TO mochi_app;
--> statement-breakpoint
GRANT UPDATE (status, decided_at) ON join_requests TO mochi_app;
--> statement-breakpoint
-- never re-assign a row to another user: that would make someone a member without their
-- consent, and the policy only checks that the caller is the organizer
GRANT UPDATE (share_percentage, status) ON gift_contributions TO mochi_app;
--> statement-breakpoint
-- events and notices are written by database functions and triggers only
GRANT SELECT ON activity_events, notices, users, user_public_profiles TO mochi_app;
--> statement-breakpoint
-- users are created and linked by Better Auth; the app only renames the caller
GRANT UPDATE (display_name, updated_at) ON users TO mochi_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions, accounts, verifications TO mochi_auth;
--> statement-breakpoint
-- the helpers are needed by the policies; trigger and internal functions are granted to nobody
GRANT EXECUTE ON FUNCTION
    current_app_user_id(), is_list_owner(uuid), is_list_guest(uuid), is_item_guest(uuid), can_reserve_item(uuid),
    is_reservation_guest(uuid), is_pool_guest(uuid), is_pool_organizer(uuid),
    is_pool_member(uuid, uuid), can_join_pool(uuid),
    guest_view_list_by_token(text), guest_view_items_by_token(text), accept_share_token(text),
    invite_by_email(uuid, text, text), is_invitation_token(text), leave_pool(uuid), leave_list(uuid),
    remove_list_member(uuid, uuid), mark_item_received(uuid), erase_my_account()
TO mochi_app;
--> statement-breakpoint
-- the only role that may read e-mail addresses
GRANT EXECUTE ON FUNCTION take_notice_mails() TO mochi_auth;
