-- The activity feed. Events are still written by the database only, now also by triggers.
--
-- Who reads what:
--   owner        'owner_safe' events of the own list, never anything about a gift
--   list guest   'owner_safe', plus that a wish was reserved or is free again (the app shows no name)
--   pool member  who joined or left THAT pool (metadata.poolId: a later pool on the same wish
--                must not show who was in an earlier one)
DROP POLICY activity_events_select ON activity_events;
--> statement-breakpoint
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
DROP FUNCTION is_item_pool_member(uuid);
--> statement-breakpoint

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
