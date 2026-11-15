-- ============================================================================
-- Custom migration: RLS helpers, policies, grants, triggers, access functions
-- ============================================================================
-- Runs as `mochi_owner` (schema owner, NOT a superuser, no BYPASSRLS).
--
-- Design notes
--   * Tables use ENABLE (not FORCE) ROW LEVEL SECURITY. The table owner is
--     therefore exempt, and SECURITY DEFINER helpers owned by `mochi_owner`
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

-- ----------------------------------------------------------------------------
-- 1. Session helper
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION current_app_user_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$
    SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid;
$$;
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 2. SECURITY DEFINER access helpers
-- ----------------------------------------------------------------------------

-- The caller owns the list.
CREATE OR REPLACE FUNCTION is_list_owner(p_list uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM lists l
        WHERE l.id = p_list AND l.owner_id = current_app_user_id()
    );
$$;
--> statement-breakpoint

-- The caller is an accepted NON-OWNER guest of the list.
CREATE OR REPLACE FUNCTION is_list_guest(p_list uuid) RETURNS boolean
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

CREATE OR REPLACE FUNCTION is_item_guest(p_item uuid) RETURNS boolean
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
CREATE OR REPLACE FUNCTION can_reserve_item(p_item uuid) RETURNS boolean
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

CREATE OR REPLACE FUNCTION is_reservation_guest(p_reservation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM reservations r
        WHERE r.id = p_reservation AND is_item_guest(r.item_id)
    );
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION is_reservation_organizer(p_reservation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM gift_pools p
        WHERE p.reservation_id = p_reservation
          AND p.organizer_id = current_app_user_id()
    );
$$;
--> statement-breakpoint

-- The caller is a guest of the list the pool belongs to.
CREATE OR REPLACE FUNCTION is_pool_guest(p_pool uuid) RETURNS boolean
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

CREATE OR REPLACE FUNCTION is_pool_organizer(p_pool uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM gift_pools p
        WHERE p.id = p_pool AND p.organizer_id = current_app_user_id()
    );
$$;
--> statement-breakpoint

-- p_user has a contribution row in the pool. Only answers for pool guests, so
-- the function cannot be used to probe pools the caller has no access to.
CREATE OR REPLACE FUNCTION is_pool_member(p_pool uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT is_pool_guest(p_pool) AND EXISTS (
        SELECT 1 FROM gift_contributions c
        WHERE c.pool_id = p_pool AND c.contributor_id = p_user
    );
$$;
--> statement-breakpoint

-- The caller may add their own contribution: guest of the list and the pool is
-- open, or they are the organizer, or their join request was approved.
CREATE OR REPLACE FUNCTION can_join_pool(p_pool uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM gift_pools p
        WHERE p.id = p_pool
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

-- ----------------------------------------------------------------------------
-- 3. Enable RLS
-- ----------------------------------------------------------------------------
ALTER TABLE users              ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE lists              ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE list_items         ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE list_shares        ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE reservations       ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE gift_pools         ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE join_requests      ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE gift_contributions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE activity_events    ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE sessions           ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE accounts           ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE verifications      ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 4. Policies
-- ----------------------------------------------------------------------------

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
CREATE POLICY list_items_update ON list_items FOR UPDATE
    USING (is_list_owner(list_id))
    WITH CHECK (is_list_owner(list_id));
--> statement-breakpoint
CREATE POLICY list_items_delete ON list_items FOR DELETE
    USING (is_list_owner(list_id));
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
CREATE POLICY reservations_insert ON reservations FOR INSERT
    WITH CHECK (reserved_by = current_app_user_id() AND can_reserve_item(item_id));
--> statement-breakpoint
CREATE POLICY reservations_update ON reservations FOR UPDATE
    USING (
        is_item_guest(item_id)
        AND (reserved_by = current_app_user_id() OR is_reservation_organizer(id))
    )
    WITH CHECK (is_item_guest(item_id));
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
    USING (organizer_id = current_app_user_id())
    WITH CHECK (is_pool_member(id, organizer_id));
--> statement-breakpoint
CREATE POLICY gift_pools_delete ON gift_pools FOR DELETE
    USING (organizer_id = current_app_user_id());
--> statement-breakpoint

-- ---- join_requests ----
CREATE POLICY join_requests_select ON join_requests FOR SELECT
    USING (user_id = current_app_user_id() OR is_pool_organizer(pool_id));
--> statement-breakpoint
CREATE POLICY join_requests_insert ON join_requests FOR INSERT
    WITH CHECK (user_id = current_app_user_id() AND is_pool_guest(pool_id));
--> statement-breakpoint
CREATE POLICY join_requests_update ON join_requests FOR UPDATE
    USING (user_id = current_app_user_id() OR is_pool_organizer(pool_id))
    WITH CHECK (user_id = current_app_user_id() OR is_pool_organizer(pool_id));
--> statement-breakpoint

-- ---- gift_contributions ----
-- Contribution details (incl. percentages) are visible to pool members only.
CREATE POLICY gift_contributions_select ON gift_contributions FOR SELECT
    USING (is_pool_member(pool_id, current_app_user_id()));
--> statement-breakpoint
CREATE POLICY gift_contributions_insert ON gift_contributions FOR INSERT
    WITH CHECK (contributor_id = current_app_user_id() AND can_join_pool(pool_id));
--> statement-breakpoint
CREATE POLICY gift_contributions_update ON gift_contributions FOR UPDATE
    USING (contributor_id = current_app_user_id() OR is_pool_organizer(pool_id))
    WITH CHECK (contributor_id = current_app_user_id() OR is_pool_organizer(pool_id));
--> statement-breakpoint
CREATE POLICY gift_contributions_delete ON gift_contributions FOR DELETE
    USING (contributor_id = current_app_user_id() OR is_pool_organizer(pool_id));
--> statement-breakpoint

-- ---- activity_events ----
-- The owner only ever receives (and creates) 'owner_safe' events.
CREATE POLICY activity_events_select ON activity_events FOR SELECT
    USING (
        (is_list_owner(list_id) AND visibility_scope = 'owner_safe')
        OR is_list_guest(list_id)
    );
--> statement-breakpoint
CREATE POLICY activity_events_insert ON activity_events FOR INSERT
    WITH CHECK (
        actor_id = current_app_user_id()
        AND (
            (is_list_owner(list_id) AND visibility_scope = 'owner_safe')
            OR is_list_guest(list_id)
        )
    );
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

-- ----------------------------------------------------------------------------
-- 5. Integrity triggers (rules RLS cannot express)
-- ----------------------------------------------------------------------------

-- The list owner can never be a member (guest) of their own list: that would
-- make them a "guest" and defeat owner blindness.
CREATE OR REPLACE FUNCTION list_shares_no_owner_member() RETURNS trigger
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

-- Sum of share_percentage per pool must stay <= 100. The pool row is locked so
-- concurrent inserts cannot both pass the check.
CREATE OR REPLACE FUNCTION gift_contributions_check_total() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_total numeric;
BEGIN
    PERFORM 1 FROM gift_pools WHERE id = NEW.pool_id FOR UPDATE;
    SELECT COALESCE(SUM(share_percentage), 0) INTO v_total
    FROM gift_contributions
    WHERE pool_id = NEW.pool_id AND id <> NEW.id;
    IF v_total + NEW.share_percentage > 100 THEN
        RAISE EXCEPTION 'contribution percentages of a pool must not exceed 100'
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_gift_contributions_check_total
    BEFORE INSERT OR UPDATE OF share_percentage, pool_id ON gift_contributions
    FOR EACH ROW EXECUTE FUNCTION gift_contributions_check_total();
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 6. Controlled access paths (SECURITY DEFINER)
-- ----------------------------------------------------------------------------

-- Anonymous guest view of ONE list by link token. Deliberately returns NO
-- reservation data: the owner holds their own links and could otherwise open
-- one while logged out to read reservation status. Reservation info requires
-- an accepted share (which the owner can never have).
CREATE OR REPLACE FUNCTION guest_view_list_by_token(p_token text)
RETURNS TABLE (list_id uuid, title text, description text, owner_display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT l.id, l.title, l.description, u.display_name
    FROM list_shares s
    JOIN lists l ON l.id = s.list_id
    JOIN users u ON u.id = l.owner_id
    WHERE s.token = p_token AND s.user_id IS NULL AND s.status = 'pending';
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION guest_view_items_by_token(p_token text)
RETURNS TABLE (
    id uuid, name text, description text, url text, image_url text,
    price numeric, priority smallint
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT i.id, i.name, i.description, i.url, i.image_url, i.price, i.priority
    FROM list_shares s
    JOIN list_items i ON i.list_id = s.list_id
    WHERE s.token = p_token AND s.user_id IS NULL AND s.status = 'pending'
      AND NOT i.is_cleared
    ORDER BY i.created_at, i.id;
$$;
--> statement-breakpoint

-- Claim a share token as the logged-in user and return the list id.
--   * link row (no invited_email): stays pending and reusable; the caller gets
--     their own accepted membership row.
--   * email invite: the row itself is claimed (single use).
-- The list owner cannot join their own list; a user whose access was revoked
-- cannot rejoin through a link.
CREATE OR REPLACE FUNCTION accept_share_token(p_token text) RETURNS uuid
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

-- The owner marks an item as received: the item is cleared and any active
-- reservation becomes 'fulfilled'. The owner cannot touch reservations under
-- RLS, so this is the controlled path. It returns nothing and behaves the same
-- whether or not the item was reserved, so it reveals nothing to the owner.
CREATE OR REPLACE FUNCTION mark_item_received(p_item uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE
    v_user uuid := current_app_user_id();
    v_list uuid;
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

    UPDATE reservations SET status = 'fulfilled'
    WHERE item_id = p_item AND status = 'active';

    INSERT INTO activity_events (list_id, actor_id, item_id, event_type, visibility_scope)
    VALUES (v_list, v_user, p_item, 'item_received', 'owner_safe');
END;
$$;
--> statement-breakpoint

-- ----------------------------------------------------------------------------
-- 7. Privileges for the application role
-- ----------------------------------------------------------------------------
-- The role itself is created by docker/postgres/init/01-roles.sh (or by the
-- platform in production). Grants are explicit per table: new tables get NO
-- access until a migration grants it deliberately.
GRANT USAGE ON SCHEMA public TO mochi_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
    lists, list_items, list_shares, reservations, gift_pools, join_requests,
    gift_contributions
TO mochi_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON activity_events TO mochi_app;
--> statement-breakpoint
-- users: read-only for the app (rows limited by RLS); only the display name can
-- be changed. Users are created/linked by Better Auth through `mochi_auth`.
GRANT SELECT ON users TO mochi_app;
--> statement-breakpoint
GRANT UPDATE (display_name, updated_at) ON users TO mochi_app;
--> statement-breakpoint

-- Better Auth role: users + its own tables, nothing from the product tables.
GRANT USAGE ON SCHEMA public TO mochi_auth;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions, accounts, verifications TO mochi_auth;
--> statement-breakpoint

-- Functions: nothing is executable by PUBLIC; only the app role.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO mochi_app;
