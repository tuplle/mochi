-- ============================================================================
-- Custom migration: user visibility
-- ============================================================================
-- Rule: a user sees their OWN full profile row. For anyone connected through a
-- shared list (owner, guest, or co-guest) they see ONLY id + display_name:
-- never email or account data.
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

-- Sign-up and linking are done by Better Auth through the `mochi_auth` role,
-- which has no user context before the user exists, so it gets a policy of its
-- own. `mochi_app` has no INSERT privilege on users at all.
CREATE POLICY users_auth ON users TO mochi_auth USING (true) WITH CHECK (true);
--> statement-breakpoint

-- No DELETE policy for mochi_app: GDPR erasure is a deliberate backend routine.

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

GRANT SELECT ON user_public_profiles TO mochi_app;
