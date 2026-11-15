-- ============================================================================
-- Custom migration: user visibility
-- ============================================================================
-- Rule: a user sees their OWN full profile row. For anyone connected through a
-- shared list (owner, guest, or co-guest) they see ONLY id + display_name:
-- never email, OAuth identifiers or plan data.
--
--   1. RLS on `users` limits direct access to the caller's own row.
--   2. `user_public_profiles` exposes (id, display_name) of connected users.
--      The view is owned by `mochi_owner`, which is exempt from RLS (tables use
--      ENABLE, not FORCE), so it can look beyond the caller's own row while its
--      own WHERE clause does the filtering. UI that names other users must read
--      this view, never `users`.
-- ============================================================================

CREATE POLICY users_select_self ON users FOR SELECT
    USING (id = current_app_user_id());
--> statement-breakpoint

CREATE POLICY users_update_self ON users FOR UPDATE
    USING (id = current_app_user_id())
    WITH CHECK (id = current_app_user_id());
--> statement-breakpoint

-- Sign-up: the backend generates the new user's UUID first and runs the INSERT
-- in a transaction whose app.current_user_id is that UUID, so a user can only
-- ever create their own row, always on the free plan. (RETURNING also passes
-- the SELECT policy for the same reason.)
CREATE POLICY users_insert ON users FOR INSERT
    WITH CHECK (
        id = current_app_user_id()
        AND plan = 'free'
        AND plan_renews_at IS NULL
    );
--> statement-breakpoint

-- No DELETE policy: GDPR erasure is a deliberate backend routine.

-- Log-in needs to find an account by its OAuth identity before any user
-- context exists, so it goes through a narrow definer function.
CREATE OR REPLACE FUNCTION find_user_id_by_oauth(p_provider text, p_subject text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
    SELECT id FROM users
    WHERE oauth_provider = p_provider AND oauth_subject = p_subject;
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION find_user_id_by_oauth(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION find_user_id_by_oauth(text, text) TO app_user;
--> statement-breakpoint

CREATE OR REPLACE VIEW user_public_profiles
WITH (security_barrier = true) AS
SELECT u.id, u.display_name
FROM users u
WHERE
    -- yourself
    u.id = current_app_user_id()

    -- the owner of a list you are an accepted guest on
    OR EXISTS (
        SELECT 1
        FROM lists l
        JOIN list_shares s ON s.list_id = l.id
        WHERE l.owner_id = u.id
          AND s.user_id = current_app_user_id()
          AND s.status = 'accepted'
    )

    -- an accepted guest on a list you own
    OR EXISTS (
        SELECT 1
        FROM lists l
        JOIN list_shares s ON s.list_id = l.id
        WHERE l.owner_id = current_app_user_id()
          AND s.user_id = u.id
          AND s.status = 'accepted'
    )

    -- a co-guest: both of you are accepted guests on the same list
    OR EXISTS (
        SELECT 1
        FROM list_shares s1
        JOIN list_shares s2 ON s1.list_id = s2.list_id
        WHERE s1.user_id = u.id
          AND s1.status = 'accepted'
          AND s2.user_id = current_app_user_id()
          AND s2.status = 'accepted'
    );
--> statement-breakpoint

COMMENT ON VIEW user_public_profiles IS
    'id + display_name of the caller and of users connected via a shared list. '
    'Use this, not the users table, whenever the UI names another user.';
--> statement-breakpoint

GRANT SELECT ON user_public_profiles TO app_user;
