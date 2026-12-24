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
GRANT EXECUTE ON FUNCTION invite_by_email(uuid, text, text) TO mochi_app;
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
GRANT EXECUTE ON FUNCTION is_invitation_token(text) TO mochi_app;
