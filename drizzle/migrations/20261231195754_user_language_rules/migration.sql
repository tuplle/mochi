-- The language and the name card are the user's own to change (RLS: own row only).
GRANT UPDATE (locale, locale_chosen, name_card_closed) ON users TO mochi_app;
--> statement-breakpoint
-- E-mails from the queue are written in the recipient's language. Another return
-- type needs DROP + CREATE, which loses the grant.
DROP FUNCTION take_notice_mails();
--> statement-breakpoint
CREATE FUNCTION take_notice_mails() RETURNS TABLE (email text, list_title text, item_name text, share numeric, locale text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    UPDATE notices n SET mailed_at = now()
    FROM users u
    WHERE u.id = n.user_id AND n.kind = 'list_deleted' AND n.mailed_at IS NULL
    RETURNING u.email, n.list_title, n.item_name, n.share, u.locale;
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION take_notice_mails() TO mochi_auth;
--> statement-breakpoint
-- erasing an account also forgets its language and name card
CREATE OR REPLACE FUNCTION erase_my_account() RETURNS void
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
    -- the row in `users` stays, so nothing cascades: a kept passkey would still sign this account in
    DELETE FROM passkeys WHERE user_id = v_user;
    -- sign-in links asked for and not used yet hold the address
    DELETE FROM verifications WHERE strpos(lower(value), '"email":"' || lower(v_email) || '"') > 0;
    -- an unfinished passkey registration holds it too, next to the user's id
    DELETE FROM verifications WHERE strpos(value, '"userData":{"id":"' || v_user || '"') > 0;
    UPDATE users
    SET email = 'deleted-' || id || '@deleted.invalid', email_verified = false,
        display_name = 'Deleted user', image = NULL, updated_at = now(),
        locale = NULL, locale_chosen = false, name_card_closed = false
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
