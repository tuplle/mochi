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
