-- Personal notices, and erasing an account.

ALTER TABLE notices ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY notices_select ON notices FOR SELECT
    USING (user_id = current_app_user_id() AND created_at > now() - interval '30 days');
--> statement-breakpoint
GRANT SELECT ON notices TO mochi_app;
--> statement-breakpoint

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
GRANT EXECUTE ON FUNCTION take_notice_mails() TO mochi_auth;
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

CREATE OR REPLACE FUNCTION remove_list_member(p_list uuid, p_user uuid) RETURNS void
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
GRANT EXECUTE ON FUNCTION erase_my_account() TO mochi_app;
--> statement-breakpoint

-- Your own share stays yours to read (export) after you leave the list.
DROP POLICY gift_contributions_select ON gift_contributions;
--> statement-breakpoint
CREATE POLICY gift_contributions_select ON gift_contributions FOR SELECT
    USING (contributor_id = current_app_user_id() OR is_pool_member(pool_id, current_app_user_id()));
