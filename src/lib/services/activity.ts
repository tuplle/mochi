/**
 * The activity feed. RLS decides which events a person may read at all; the two
 * queries below decide what of them is shown. The owner's never names a gift.
 * Your own actions are not news, so they are left out.
 */
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { withUserContext } from "../db/context";
import { rows } from "./wishlist";

export type FeedType =
  | "guest_joined"
  | "guest_left"
  | "item_added"
  | "item_received"
  | "item_reserved"
  | "item_released"
  | "pool_joined"
  | "pool_left"
  // personal notices
  | "join_requested"
  | "join_approved"
  | "join_declined"
  | "wish_removed"
  | "wish_changed"
  | "list_deleted";

export interface FeedEntry {
  id: string;
  type: FeedType;
  at: string;
  /** `null` when the list is gone or not shared with you any more. */
  listId: string | null;
  listTitle: string;
  itemName: string | null;
  actorName: string | null;
  /** Your share in percent, on notices about a gift that is gone. */
  share: number | null;
}

export async function activityFeed(db: Db, userId: string, limit = 50): Promise<FeedEntry[]> {
  const found = await withUserContext(db, userId, async (tx) =>
    rows<Record<string, unknown>>(
      await tx.execute(sql`
      with owned as (select id, title from lists where owner_id = current_app_user_id()),
      joined as (
        select l.id, l.title from list_shares s join lists l on l.id = s.list_id
        where s.user_id = current_app_user_id() and s.status = 'accepted'),
      feed as (
        -- own lists: only who came and went
        (select e.id, e.event_type, e.created_at, o.id as list_id, o.title, null::text as item_name, e.actor_id,
                e.metadata ->> 'name' as kept_name, null::numeric as share
         from activity_events e
         join owned o on o.id = e.list_id
         where e.list_id = any(array(select id from owned))
           and e.event_type in ('guest_joined', 'guest_left')
         order by e.created_at desc limit ${limit})
        union all
        -- lists shared with me: wishes and gifts. The newest per list, so the index can stop early
        -- instead of RLS checking every event there ever was.
        (select s.*
         from joined j
         cross join lateral (
           select e.id, e.event_type, e.created_at, j.id, j.title, i.name, e.actor_id, null as kept_name,
                  null::numeric as share
           from activity_events e
           join list_items i on i.id = e.item_id
           where e.list_id = j.id
             and e.event_type in ('item_added', 'item_received', 'item_reserved', 'item_released', 'pool_joined', 'pool_left')
             and e.actor_id is distinct from current_app_user_id()
           order by e.created_at desc limit ${limit}
         ) s
         order by s.created_at desc limit ${limit})
        union all
        -- for me alone: they outlive the list they are about
        (select n.id, n.kind, n.created_at, (select id from joined where id = n.list_id), n.list_title,
                n.item_name, n.actor_id, null, n.share
         from notices n
         where n.user_id = current_app_user_id()
         order by n.created_at desc limit ${limit})
      )
      select f.id, f.event_type, f.created_at, f.list_id, f.title, f.item_name, f.share,
             -- who reserved or released is never told
             case when f.event_type not in ('item_reserved', 'item_released')
                  then coalesce(u.display_name, f.kept_name) end as actor_name
      from feed f
      left join lateral (select display_name from user_public_profiles where id = f.actor_id offset 0) u on true
      order by f.created_at desc, f.id
      limit ${limit}`),
    ),
  );
  return found.map((r) => ({
    id: r.id as string,
    type: r.event_type as FeedType,
    at: (r.created_at as Date).toISOString(),
    listId: r.list_id as string | null,
    listTitle: r.title as string,
    itemName: r.item_name as string | null,
    actorName: r.actor_name as string | null,
    share: r.share === null ? null : Number(r.share),
  }));
}
