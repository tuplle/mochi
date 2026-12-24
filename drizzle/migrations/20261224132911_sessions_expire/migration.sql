-- A browser drops an expired cookie, so Better Auth never comes across the row
-- (IP address, user agent) again. There is no scheduler: old sessions go when new ones come.
CREATE FUNCTION sessions_expire() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
BEGIN
    DELETE FROM sessions WHERE expires_at < now();
    RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER trg_sessions_expire
    BEFORE INSERT ON sessions
    FOR EACH STATEMENT EXECUTE FUNCTION sessions_expire();
