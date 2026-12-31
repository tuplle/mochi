/** The signed-in user's own account. Like wishlist.ts, everything runs through `withUserContext`. */
import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import type { Db } from "../db/client";
import { withUserContext } from "../db/context";
import type { Locale } from "../i18n/locale";
import { m } from "../i18n/m";
import { UserError, listMyLists, ownerListView, rows } from "./wishlist";

/** White space collapsed, 1–60 code points, nothing invisible or able to reorder the text around it. */
export function cleanDisplayName(value: unknown): string {
  const name = (typeof value === "string" ? value : "").replace(/\s+/g, " ").trim();
  // at least one letter, digit, punctuation mark or symbol that can be seen: some "letters"
  // (Hangul fillers) and the blank Braille pattern show as nothing
  const visible = name.replace(/[\p{Default_Ignorable_Code_Point}\u2800]/gu, "");
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(visible)) throw new UserError(m.error_name_empty());
  if ([...name].length > 60) throw new UserError(m.error_name_long());
  if (/[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(name)) throw new UserError(m.error_name_characters());
  return name;
}

export async function updateDisplayName(db: Db, userId: string, value: unknown): Promise<string> {
  const name = cleanDisplayName(value);
  await withUserContext(db, userId, (tx) =>
    tx.execute(sql`update users set display_name = ${name}, updated_at = now() where id = ${userId}`),
  );
  return name;
}

/** The language last used; `chosen` when the person picked it themselves. */
export async function saveLanguage(db: Db, userId: string, locale: Locale, chosen: boolean): Promise<void> {
  await withUserContext(db, userId, (tx) =>
    tx.execute(sql`update users set locale = ${locale}, locale_chosen = ${chosen} where id = ${userId}`),
  );
}

export async function markNameCardClosed(db: Db, userId: string): Promise<void> {
  await withUserContext(db, userId, (tx) =>
    tx.execute(sql`update users set name_card_closed = true where id = ${userId}`),
  );
}

/** See `erase_my_account()`: the row stays as "Deleted user", everything identifying goes. */
export async function eraseAccount(db: Db, userId: string): Promise<void> {
  await withUserContext(db, userId, (tx) => tx.execute(sql`select erase_my_account()`));
}

/**
 * Everything kept about one person, for the download on the account page.
 * Sessions, sign-in providers and passkeys are only visible to the auth role. Own lists
 * go through the owner queries, so nothing about gifts on them can appear.
 */
export async function exportAccount(db: Db, authPool: Pool, userId: string) {
  const profile = (
    await authPool.query(
      `select email, display_name as name, image, locale, locale_chosen, name_card_closed, invites_at, created_at
       from users where id = $1`,
      [userId],
    )
  ).rows[0];
  if (!profile) throw new UserError(m.error_account_missing());
  const sessions = (
    await authPool.query(
      "select created_at, expires_at, ip_address, user_agent from sessions where user_id = $1 order by created_at",
      [userId],
    )
  ).rows;
  const signInProviders = (
    await authPool.query(
      "select provider_id, account_id, created_at from accounts where user_id = $1 order by created_at",
      [userId],
    )
  ).rows;

  const passkeys = (
    await authPool.query(
      "select credential_id, device_type, backed_up, aaguid, created_at from passkeys where user_id = $1 order by created_at",
      [userId],
    )
  ).rows;

  const mine = await listMyLists(db, userId);
  // the owner view leaves these out for received wishes
  const receivedDetails = await withUserContext(db, userId, async (tx) =>
    rows<{
      id: string;
      description: string | null;
      url: string | null;
      price: string | null;
      icon: string | null;
      priority: number | null;
    }>(
      await tx.execute(sql`
        select id, description, url, price::text as price, icon, priority from list_items
        where is_cleared and list_id = any(array(select id from lists where owner_id = current_app_user_id()))`),
    ),
  );
  const details = new Map(receivedDetails.map(({ id, ...rest }) => [id, rest]));
  const lists = [];
  for (const list of mine.filter((l) => l.isOwner)) {
    const view = await ownerListView(db, userId, list.id);
    if (!view) continue;
    lists.push({
      title: list.title,
      description: list.description,
      eventDate: view.list.eventDate,
      wishes: view.items.map(({ name, description, url, price, icon, priority }) => ({
        name,
        description,
        url,
        price,
        icon,
        priority,
      })),
      received: view.received.map(({ id, name, clearedAt, contributors }) => ({
        name,
        ...details.get(id),
        receivedAt: clearedAt,
        contributors,
      })),
      invitations: view.invitations.map(({ email }) => email),
    });
  }

  const own = await withUserContext(db, userId, async (tx) => ({
    sharedWithMe: rows(
      await tx.execute(sql`
        select l.title, s.accepted_at as "joinedAt" from list_shares s join lists l on l.id = s.list_id
        where s.user_id = ${userId} and s.status = 'accepted'
        order by lower(l.title), l.id`),
    ),
    // What the user did, as far as RLS lets them read it: an owner never gets the guest-only
    // events, not even those their own removal of a member caused. No metadata: it names others.
    // The bound id rather than current_app_user_id(), so it filters before the policy runs.
    activity: rows(
      await tx.execute(sql`
        select e.event_type as type, l.title as list, i.name as wish, e.created_at as at
        from activity_events e
        join lists l on l.id = e.list_id
        left join list_items i on i.id = e.item_id
        where e.actor_id = ${userId}
        order by e.created_at, e.id`),
    ),
    // left joins: of a finished gift on a list you left, only your share is still readable
    gifts: rows(
      await tx.execute(sql`
        select l.title as list, i.name as wish, r.status, p.organizer_id = current_app_user_id() as organizer,
               c.share_percentage::float as "sharePercent"
        from gift_contributions c
        left join gift_pools p on p.id = c.pool_id
        left join reservations r on r.id = p.reservation_id
        left join list_items i on i.id = r.item_id
        left join lists l on l.id = i.list_id
        where c.contributor_id = current_app_user_id()
        order by c.joined_at, c.id`),
    ),
    joinRequests: rows(
      await tx.execute(sql`
        select l.title as list, i.name as wish, j.status, j.created_at as at, j.decided_at as "decidedAt"
        from join_requests j
        left join gift_pools p on p.id = j.pool_id
        left join reservations r on r.id = p.reservation_id
        left join list_items i on i.id = r.item_id
        left join lists l on l.id = i.list_id
        where j.user_id = current_app_user_id()
        order by j.created_at, j.id`),
    ),
    notices: rows(
      await tx.execute(sql`
        select kind, list_title as list, item_name as wish, share::float as "sharePercent", created_at as at
        from notices where user_id = current_app_user_id() order by created_at, id`),
    ),
  }));

  return {
    exportedAt: new Date().toISOString(),
    profile,
    signInProviders,
    sessions,
    passkeys,
    lists,
    ...own,
  };
}
