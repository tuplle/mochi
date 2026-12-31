/**
 * Application services: every function takes the signed-in user's id and runs
 * through `withUserContext`, so Postgres RLS is always the second line of defence.
 *
 * OWNER BLINDNESS AT THE QUERY LAYER: the *owner* functions below never read
 * `reservations`, `gift_pools`, `gift_contributions` or `join_requests`. The
 * *guest* functions are the only readers of that data. Do not merge the two
 * and do not filter reservation columns in a serializer.
 */
import { randomBytes } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { mailHtml } from "../mail-html";
import type { Db } from "../db/client";
import { withUserContext } from "../db/context";
import { currentLocale, m } from "../i18n/m";
import type { MailSender } from "../mail";
import { poolAmounts } from "../pool-amounts";
import { cleanIcon } from "../wish-icons";

type Row = Record<string, unknown>;
export const rows = <T extends Row>(res: { rows: unknown[] }) => res.rows as T[];

export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

/** PostgreSQL error code/message of the underlying driver error (Drizzle wraps it in `cause`). */
const pgError = (e: unknown): { code?: string; message: string } => {
  const cause = (e as { cause?: { code?: string; message?: string } })?.cause;
  return { code: cause?.code, message: cause?.message ?? (e as Error)?.message ?? String(e) };
};

/**
 * What the database functions raise, in the words of the request's language.
 * `db-messages.spec.ts` reads the migrations and fails when one is missing here.
 */
export const DB_MESSAGES = new Map<string, () => string>([
  ["you are no longer on this list", () => m.db_not_on_list()],
  ["this item is no longer available", () => m.db_item_unavailable()],
  ["this gift is already finished", () => m.db_gift_finished()],
  ["that person is no longer part of this gift", () => m.db_person_left_gift()],
  ["invalid share token", () => m.error_link_invalid()],
  ["owner of the list", () => m.error_own_list()],
  ["You are not allowed to do that.", () => m.error_not_allowed()],
  ["That is your own address.", () => m.db_own_address()],
  ["You can send 20 invitations in 24 hours. Try again later.", () => m.db_invitation_limit()],
  ["pool not found", () => m.db_gift_missing()],
  ["transfer the organizer role first", () => m.db_transfer_first()],
  ["list not found", () => m.db_list_missing()],
  ["transfer the organizer role of shared gifts first", () => m.db_transfer_shared_first()],
  ["member not found", () => m.db_member_missing()],
  ["item not found", () => m.db_item_missing()],
]);

/** Maps database rule violations to messages that are safe to show. Anything unexpected is rethrown. */
export function translate(e: unknown): never {
  const { code, message } = pgError(e);
  if (code === "23505" && /uq_one_active_reservation/.test(message)) throw new UserError(m.error_just_reserved());
  if (code === "23505") throw new UserError(m.error_exists());
  // the item or pool was removed while this request was on its way
  if (code === "23503") throw new UserError(m.error_gone());
  if (code === "42501" || /row-level security/.test(message)) throw new UserError(m.error_not_allowed());
  // a message without a text here is not shown: it was not written for a person
  if (code === "P0001" || code === "P0002") throw new UserError((DB_MESSAGES.get(message) ?? m.error_generic)());
  throw e;
}

// ----------------------------------------------------------------------------
// Input validation
// ----------------------------------------------------------------------------

export interface ItemInput {
  name: string;
  description?: string;
  url?: string;
  price?: string;
}

export function cleanText(value: unknown, max: number): string | null {
  // a form sends line breaks as CRLF, the browser's `maxlength` counts them as one character
  const text = typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
  return text ? text.slice(0, max) : null;
}

/** Only http(s) links are accepted: a `javascript:` URL rendered as an href would be an XSS vector. */
export function cleanUrl(value: unknown): string | null {
  // never shortened, and the limit is on the result too: encoding makes a link longer,
  // and what is stored has to pass again unchanged when the wish is edited
  const max = 8000;
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max) return null;
  try {
    const url = new URL(text);
    const out = url.toString();
    return (url.protocol === "http:" || url.protocol === "https:") && out.length <= max ? out : null;
  } catch {
    return null;
  }
}

/** A calendar day as `YYYY-MM-DD`, what a date input sends. */
export function cleanDay(value: unknown): string | null {
  const text = cleanText(value, 20);
  if (!text) return null;
  const day = /^(19|20|21)\d\d-\d\d-\d\d$/.test(text) ? new Date(`${text}T00:00:00Z`) : null;
  // the round trip refuses days that do not exist, such as 30 February
  if (!day || Number.isNaN(day.getTime()) || !day.toISOString().startsWith(text)) throw new UserError(m.error_date());
  return text;
}

export function cleanPrice(value: unknown): string | null {
  const text = cleanText(value, 20)?.replace(",", ".");
  if (!text || !/^\d{1,8}(\.\d{1,2})?$/.test(text)) return null;
  return text;
}

// ----------------------------------------------------------------------------
// Lists (both roles)
// ----------------------------------------------------------------------------

export interface ListSummary {
  id: string;
  title: string;
  description: string | null;
  eventDate: string | null;
  isOwner: boolean;
  /** Without the received ones. */
  wishCount: number;
  /** People who joined; told to the owner only. */
  joinedCount: number | null;
  /** Told to guests only. */
  ownerName: string | null;
}

/**
 * Lists the user owns or is a guest of. Ordered by title: never by anything that reservation activity could move,
 * and nothing here comes from reservations or pools (the owner reads it too).
 */
export async function listMyLists(db: Db, userId: string): Promise<ListSummary[]> {
  return withUserContext(db, userId, async (tx) =>
    rows<{
      id: string;
      title: string;
      description: string | null;
      event_date: string | null;
      is_owner: boolean;
      wish_count: number;
      joined_count: number | null;
      owner_name: string | null;
    }>(
      await tx.execute(sql`
        select l.id, l.title, l.description, l.event_date::text as event_date,
               l.owner_id = current_app_user_id() as is_owner,
               (select count(*)::int from list_items i where i.list_id = l.id and not i.is_cleared) as wish_count,
               case when l.owner_id = current_app_user_id() then
                 (select count(*)::int from list_shares s
                   where s.list_id = l.id and s.status = 'accepted' and s.user_id is not null)
               end as joined_count,
               o.display_name as owner_name
        from lists l
        left join lateral (
          select display_name from user_public_profiles
          where id = l.owner_id and l.owner_id <> current_app_user_id() offset 0) o on true
        -- the ids let the index do the work; without them RLS runs on every list in the database
        where l.id = any(array(
          select id from lists where owner_id = current_app_user_id()
          union
          select list_id from list_shares where user_id = current_app_user_id() and status = 'accepted'))
        order by lower(l.title), l.id`),
    ).map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      eventDate: r.event_date,
      isOwner: r.is_owner,
      wishCount: r.wish_count,
      joinedCount: r.joined_count,
      ownerName: r.owner_name,
    })),
  );
}

interface ListInput {
  title: unknown;
  description?: unknown;
  eventDate?: unknown;
}

function listFields(input: ListInput) {
  const title = cleanText(input.title, 120);
  if (!title) throw new UserError(m.error_list_title());
  return { title, description: cleanText(input.description, 1000), eventDate: cleanDay(input.eventDate) };
}

export async function createList(db: Db, userId: string, input: ListInput): Promise<string> {
  const { title, description, eventDate } = listFields(input);
  return withUserContext(
    db,
    userId,
    async (tx) =>
      rows<{ id: string }>(
        await tx.execute(sql`insert into lists (owner_id, title, description, event_date)
                           values (${userId}, ${title}, ${description}, ${eventDate}) returning id`),
      )[0].id,
  ).catch(translate);
}

/** Whether the caller owns the list, is a guest, or has no access (`null`). */
export async function listRole(db: Db, userId: string, listId: string): Promise<"owner" | "guest" | null> {
  return withUserContext(db, userId, async (tx) => {
    const r = rows<{ is_owner: boolean }>(
      await tx.execute(sql`select owner_id = current_app_user_id() as is_owner from lists where id = ${listId}`),
    )[0];
    if (!r) return null;
    return r.is_owner ? "owner" : "guest";
  });
}

// ----------------------------------------------------------------------------
// OWNER VIEW: no reservation, pool or contribution tables are touched here.
// ----------------------------------------------------------------------------

export interface OwnerItem {
  id: string;
  name: string;
  icon: string | null;
  priority: number | null;
  description: string | null;
  url: string | null;
  price: string | null;
}
export interface ReceivedItem {
  id: string;
  name: string;
  icon: string | null;
  clearedAt: string | null;
  contributors: string[];
}
export interface ShareLink {
  id: string;
  token: string;
  status: "pending" | "revoked";
  canReserve: boolean;
}
export interface Person {
  userId: string;
  name: string;
}
export interface OwnerListView {
  list: { id: string; title: string; description: string | null; eventDate: string | null };
  items: OwnerItem[];
  received: ReceivedItem[];
  links: ShareLink[];
  /** E-mail invitations nobody has accepted yet. */
  invitations: { id: string; email: string }[];
  /** People who joined the list. Names only, ordered by name: nothing here moves with reservations. */
  people: Person[];
}

export async function ownerListView(db: Db, userId: string, listId: string): Promise<OwnerListView | null> {
  return withUserContext(db, userId, async (tx) => {
    const list = rows<{ id: string; title: string; description: string | null; eventDate: string | null }>(
      await tx.execute(
        sql`select id, title, description, event_date::text as "eventDate" from lists where id = ${listId} and owner_id = ${userId}`,
      ),
    )[0];
    if (!list) return null;

    const items = rows<{
      id: string;
      name: string;
      description: string | null;
      url: string | null;
      price: string | null;
      icon: string | null;
      priority: number | null;
    }>(
      await tx.execute(sql`
        select id, name, description, url, price::text as price, icon, priority
        from list_items where list_id = ${listId} and not is_cleared
        order by priority desc nulls last, created_at, id`),
    );

    // Received gifts: the contributor names come from the owner-safe event written by mark_item_received().
    const received = rows<{
      id: string;
      name: string;
      icon: string | null;
      cleared_at: string | null;
      contributors: unknown;
    }>(
      await tx.execute(sql`
        select i.id, i.name, i.icon, i.cleared_at::text as cleared_at,
               (select e.metadata -> 'contributors' from activity_events e
                 where e.item_id = i.id and e.event_type = 'item_received' order by e.created_at desc, e.id limit 1) as contributors
        from list_items i where i.list_id = ${listId} and i.is_cleared
        order by i.cleared_at desc, i.id`),
    ).map((r) => ({
      id: r.id,
      name: r.name,
      icon: r.icon,
      clearedAt: r.cleared_at,
      contributors: Array.isArray(r.contributors) ? (r.contributors as string[]) : [],
    }));

    const links = rows<{ id: string; token: string; status: "pending" | "revoked"; can_reserve: boolean }>(
      await tx.execute(sql`
        select id, token, status, can_reserve from list_shares
        where list_id = ${listId} and user_id is null and invited_email is null
        order by created_at, id`),
    ).map((r) => ({ id: r.id, token: r.token, status: r.status, canReserve: r.can_reserve }));

    const invitations = rows<{ id: string; email: string }>(
      await tx.execute(sql`
        select id, invited_email as email from list_shares
        where list_id = ${listId} and user_id is null and invited_email is not null and status = 'pending'
        order by created_at, id`),
    );

    const people = rows<{ user_id: string; name: string }>(
      await tx.execute(sql`
        select s.user_id, u.display_name as name
        from list_shares s
        cross join lateral (select display_name from user_public_profiles where id = s.user_id offset 0) u
        where s.list_id = ${listId} and s.status = 'accepted'
        order by u.display_name, s.user_id`),
    ).map((r) => ({ userId: r.user_id, name: r.name }));

    return {
      list,
      people,
      items: items.map((r) => ({
        id: r.id,
        name: r.name,
        icon: r.icon,
        priority: r.priority,
        description: r.description,
        url: r.url,
        price: r.price,
      })),
      received,
      links,
      invitations,
    };
  });
}

/** Everything on it goes; the database tells the members of the gifts (see notice_list_deleted). */
export async function deleteList(db: Db, userId: string, listId: string): Promise<void> {
  const removed = await withUserContext(db, userId, async (tx) =>
    rows(await tx.execute(sql`delete from lists where id = ${listId} returning id`)),
  ).catch(translate);
  if (removed.length === 0) throw new UserError(m.error_gone());
}

export async function updateList(db: Db, userId: string, listId: string, input: ListInput): Promise<void> {
  const { title, description, eventDate } = listFields(input);
  const changed = await withUserContext(db, userId, async (tx) =>
    rows(
      await tx.execute(sql`update lists set title = ${title}, description = ${description}, event_date = ${eventDate}, updated_at = now()
                           where id = ${listId} returning id`),
    ),
  ).catch(translate);
  if (changed.length === 0) throw new UserError(m.error_gone());
}

/** 1 "really want it", 2 "dream wish"; anything else is "nice to have", stored as `null`. */
const cleanPriority = (value: unknown): 1 | 2 | null => {
  if (value === "1") return 1;
  return value === "2" ? 2 : null;
};

function itemFields(input: Record<string, unknown>) {
  const name = cleanText(input.name, 160);
  if (!name) throw new UserError(m.error_item_name());
  const price = cleanPrice(input.price);
  if (!price && cleanText(input.price, 20)) throw new UserError(m.error_price());
  return {
    name,
    price,
    url: cleanUrl(input.url),
    description: cleanText(input.description, 1000),
    icon: cleanIcon(input.icon),
    priority: cleanPriority(input.priority),
  };
}

export async function addItem(db: Db, userId: string, listId: string, input: Record<string, unknown>): Promise<void> {
  const { name, description, url, price, icon, priority } = itemFields(input);
  await withUserContext(db, userId, (tx) =>
    tx.execute(sql`
      insert into list_items (list_id, name, description, url, price, icon, priority)
      values (${listId}, ${name}, ${description}, ${url}, ${price}, ${icon}, ${priority})`),
  ).catch(translate);
}

/**
 * The same for a free and a reserved wish: the owner must see no difference.
 * The database tells the members of the gift (see notice_wish_changed).
 */
export async function updateItem(
  db: Db,
  userId: string,
  itemId: string,
  input: Record<string, unknown>,
): Promise<void> {
  const { name, description, url, price, icon, priority } = itemFields(input);
  // dropping it silently, as on adding, would wipe the saved link
  if (!url && cleanText(input.url, 1)) throw new UserError(m.error_link_address());
  const changed = await withUserContext(db, userId, async (tx) =>
    rows(
      await tx.execute(sql`
        update list_items
        set name = ${name}, description = ${description}, url = ${url}, price = ${price}, icon = ${icon}, priority = ${priority}, updated_at = now()
        where id = ${itemId} returning id`),
    ),
  ).catch(translate);
  // RLS hides what may not be edited (a received gift), so nothing happens without an error
  if (changed.length === 0) throw new UserError(m.error_gone());
}

export async function removeItem(db: Db, userId: string, itemId: string): Promise<void> {
  const removed = await withUserContext(db, userId, async (tx) =>
    rows(await tx.execute(sql`delete from list_items where id = ${itemId} returning id`)),
  ).catch(translate);
  // RLS hides what may not be deleted (a received gift), so nothing happens without an error
  if (removed.length === 0) throw new UserError(m.error_gone());
}

export interface ReceivedGift {
  itemId: string;
  name: string;
  contributors: string[];
}

/** Returns who gave the gift: the moment the owner is allowed to learn it. */
export async function markItemReceived(db: Db, userId: string, itemId: string): Promise<ReceivedGift> {
  return withUserContext(db, userId, async (tx) => {
    await tx.execute(sql`select mark_item_received(${itemId})`);
    // the names only: the event also holds the contributors' ids, which the owner never gets
    const [gift] = rows<{ name: string; contributors: unknown }>(
      await tx.execute(sql`
        select i.name, e.metadata -> 'contributors' as contributors
        from list_items i left join activity_events e on e.item_id = i.id and e.event_type = 'item_received'
        where i.id = ${itemId} order by e.created_at desc, e.id limit 1`),
    );
    // removed while the request was on its way
    if (!gift) throw new UserError(m.error_gone());
    const contributors = Array.isArray(gift.contributors) ? (gift.contributors as string[]) : [];
    return { itemId, name: gift.name, contributors };
  }).catch(translate);
}

/** A new reusable share link. 256 random bits, url-safe. */
export async function createShareLink(db: Db, userId: string, listId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await withUserContext(db, userId, (tx) =>
    tx.execute(sql`insert into list_shares (list_id, token) values (${listId}, ${token})`),
  ).catch(translate);
  return token;
}

export async function revokeShareLink(db: Db, userId: string, linkId: string): Promise<void> {
  const revoked = await withUserContext(db, userId, async (tx) =>
    rows(
      await tx.execute(sql`update list_shares set status = 'revoked', revoked_at = now()
                           where id = ${linkId} and user_id is null returning id`),
    ),
  ).catch(translate);
  // an invitation accepted meanwhile is a membership now: saying "withdrawn" would mislead
  if (revoked.length === 0) throw new UserError(m.error_link_used());
}

/** How invitations leave: the sender and the public origin (never taken from the request's Host header). */
export interface Mailing {
  send: MailSender;
  origin: string;
}

// the labels of the domain exclude the dot: no backtracking
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>".]+(\.[^\s@,;<>".]+)+$/;

/**
 * Sends an invitation only that address can accept. Inviting it again sends the
 * same link. The database counts the daily limit (see `invite_by_email`).
 */
export async function inviteByEmail(
  db: Db,
  userId: string,
  listId: string,
  rawEmail: unknown,
  { send, origin }: Mailing,
): Promise<void> {
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  if (email.length > 254 || !EMAIL.test(email)) throw new UserError(m.error_email_address());
  const invitation = await withUserContext(
    db,
    userId,
    async (tx) =>
      rows<{ token: string; title: string; inviter: string }>(
        await tx.execute(sql`
        select invite_by_email(${listId}, ${email}, ${randomBytes(32).toString("base64url")}) as token,
               (select title from lists where id = ${listId}) as title,
               (select display_name from users where id = current_app_user_id()) as inviter`),
      )[0],
  ).catch(translate);

  // both are typed by a user and end up in a subject line
  const [title, inviter] = [invitation.title, invitation.inviter].map((text) => text.replace(/\s+/g, " "));
  const url = new URL(`/join/${invitation.token}/`, origin);
  await send({
    to: email,
    subject: m.mail_invite_subject({ inviter, title }),
    text: `${m.mail_invite_body({ inviter, title })}\n\n${m.mail_invite_open()}\n${url}\n\n${m.mail_invite_how({ email })}\n\n${m.mail_invite_ignore({ inviter })}\n`,
    html: mailHtml({
      lang: currentLocale(),
      title: m.mail_invite_title({ inviter }),
      paragraphs: [m.mail_invite_body({ inviter, title }), m.mail_invite_how({ email })],
      button: { label: m.mail_invite_button(), url: url.href },
      footer: m.mail_invite_ignore({ inviter }),
    }),
  }).catch((error: unknown) => {
    console.error("sending an invitation failed:", (error as Error).message);
    throw new UserError(m.error_mail_send());
  });
}

/** Removes a person from the list for good. Says nothing about what they had reserved. */
export async function removeMember(db: Db, userId: string, listId: string, memberId: string): Promise<void> {
  await withUserContext(db, userId, (tx) => tx.execute(sql`select remove_list_member(${listId}, ${memberId})`)).catch(
    translate,
  );
}

// ----------------------------------------------------------------------------
// ANONYMOUS VIEW by share token: the list and how many wishes it has, never the
// wishes themselves and never reservation data.
// ----------------------------------------------------------------------------

export interface PublicListView {
  title: string;
  description: string | null;
  eventDate: string | null;
  ownerName: string;
  /** Sent to one e-mail address: only that one can join. */
  invitation: boolean;
  /** Open wishes. Which ones they are is for those who join. */
  wishCount: number;
}

export async function publicListByToken(db: Db, token: string): Promise<PublicListView | null> {
  if (!token || token.length > 200) return null;
  return withUserContext(db, null, async (tx) => {
    const list = rows<{
      title: string;
      description: string | null;
      event_date: string | null;
      owner_display_name: string;
      invitation: boolean;
    }>(
      await tx.execute(sql`
        select title, description, event_date::text as event_date, owner_display_name, is_invitation_token(${token}) as invitation
        from guest_view_list_by_token(${token})`),
    )[0];
    if (!list) return null;
    const [count] = rows<{ wishes: number }>(
      await tx.execute(sql`select guest_count_items_by_token(${token}) as wishes`),
    );
    return {
      title: list.title,
      description: list.description,
      eventDate: list.event_date,
      ownerName: list.owner_display_name,
      invitation: list.invitation,
      wishCount: count.wishes,
    };
  });
}

/** Joins the list behind a share link (signed-in users only). Returns the list id. */
export async function acceptShare(db: Db, userId: string, token: string): Promise<string> {
  return withUserContext(
    db,
    userId,
    async (tx) =>
      rows<{ list_id: string }>(await tx.execute(sql`select accept_share_token(${token}) as list_id`))[0].list_id,
  ).catch(translate);
}

/** The list the caller has already joined and this very link leads to; null for its owner and for everybody else. */
export async function joinedListByToken(db: Db, userId: string, token: string): Promise<string | null> {
  return withUserContext(db, userId, async (tx) => {
    const found = rows<{ list_id: string }>(
      await tx.execute(sql`
        -- an accepted invitation is used up: it is the caller's own row
        select list_id from list_shares
        where token = ${token} and user_id = current_app_user_id() and status = 'accepted'
        union all
        -- a link that is still open: RLS shows the list to its owner and its guests only
        select l.id from guest_view_list_by_token(${token}) v join lists l on l.id = v.list_id
        where l.owner_id <> current_app_user_id()`),
    )[0];
    return found?.list_id ?? null;
  });
}

export async function leaveList(db: Db, userId: string, listId: string): Promise<void> {
  await withUserContext(db, userId, (tx) => tx.execute(sql`select leave_list(${listId})`)).catch(translate);
}

// ----------------------------------------------------------------------------
// GUEST VIEW: the only reader of reservations, pools and contributions.
// ----------------------------------------------------------------------------

export interface PoolMember {
  userId: string;
  name: string;
  share: number | null;
  /** What `share` is of the price, see `poolAmounts`; null when the wish has no price. */
  amount: string | null;
  isOrganizer: boolean;
}
export interface PoolRequest {
  id: string;
  userId: string;
  name: string;
}
export interface GuestItem {
  id: string;
  name: string;
  icon: string | null;
  priority: number | null;
  description: string | null;
  url: string | null;
  price: string | null;
  /** null = available */
  reservation: null | {
    poolId: string;
    joinMode: "open" | "approval_required";
    role: "organizer" | "member" | null;
    hasPendingRequest: boolean;
    /** The organizer approved the request: the guest can now join. */
    hasApprovedRequest: boolean;
    hasDeclinedRequest: boolean;
    /** Only members see who is in the pool and the shares; everybody else sees that it is reserved. */
    members: PoolMember[] | null;
    requests: PoolRequest[];
  };
}
export interface GuestListView {
  list: { id: string; title: string; description: string | null; eventDate: string | null; ownerName: string };
  canReserve: boolean;
  items: GuestItem[];
  /** Received gifts the caller paid into: the split stays visible to the pool. */
  finished: { id: string; name: string; members: PoolMember[] }[];
}

/** What the caller is in a pool; `null` for a guest outside it. */
const poolRole = (item: { is_organizer: boolean | null; is_member: boolean | null }) => {
  if (item.is_organizer) return "organizer";
  return item.is_member ? "member" : null;
};

export async function guestListView(db: Db, userId: string, listId: string): Promise<GuestListView | null> {
  return withUserContext(db, userId, async (tx) => {
    const list = rows<{
      id: string;
      title: string;
      description: string | null;
      event_date: string | null;
      owner_name: string | null;
      can_reserve: boolean;
    }>(
      await tx.execute(sql`
        select l.id, l.title, l.description, l.event_date::text as event_date,
               (select display_name from user_public_profiles where id = l.owner_id) as owner_name,
               coalesce((select s.can_reserve from list_shares s
                          where s.list_id = l.id and s.user_id = ${userId} and s.status = 'accepted'), false) as can_reserve
        from lists l where l.id = ${listId} and l.owner_id <> ${userId}`),
    )[0];
    if (!list) return null;

    const items = rows<{
      id: string;
      name: string;
      description: string | null;
      url: string | null;
      price: string | null;
      icon: string | null;
      priority: number | null;
      pool_id: string | null;
      join_mode: "open" | "approval_required" | null;
      is_organizer: boolean | null;
      is_member: boolean | null;
      has_request: boolean | null;
      has_approved: boolean | null;
      has_declined: boolean | null;
    }>(
      await tx.execute(sql`
        select i.id, i.name, i.description, i.url, i.price::text as price, i.icon, i.priority,
               p.id as pool_id, p.join_mode,
               p.organizer_id = ${userId} as is_organizer,
               exists (select 1 from gift_contributions c where c.pool_id = p.id and c.contributor_id = ${userId}) as is_member,
               exists (select 1 from join_requests jr where jr.pool_id = p.id and jr.user_id = ${userId} and jr.status = 'pending') as has_request,
               exists (select 1 from join_requests jr where jr.pool_id = p.id and jr.user_id = ${userId} and jr.status = 'approved') as has_approved,
               exists (select 1 from join_requests jr where jr.pool_id = p.id and jr.user_id = ${userId} and jr.status = 'declined') as has_declined
        from list_items i
        left join reservations r on r.item_id = i.id and r.status = 'active'
        left join gift_pools p on p.reservation_id = r.id
        where i.list_id = ${listId} and not i.is_cleared
        order by i.priority desc nulls last, i.created_at, i.id`),
    );

    const finished = rows<{ id: string; name: string; price: string | null; pool_id: string }>(
      await tx.execute(sql`
        select i.id, i.name, i.price::text as price, p.id as pool_id
        from list_items i
        join reservations r on r.item_id = i.id and r.status = 'fulfilled'
        join gift_pools p on p.reservation_id = r.id
        where i.list_id = ${listId} and i.is_cleared
          and exists (select 1 from gift_contributions c where c.pool_id = p.id and c.contributor_id = ${userId})
        order by i.cleared_at desc, i.id`),
    );

    const memberPools = [
      ...items.filter((i) => i.pool_id && i.is_member).map((i) => i.pool_id as string),
      ...finished.map((f) => f.pool_id),
    ];
    const members = new Map<string, Omit<PoolMember, "amount">[]>();
    const requests = new Map<string, PoolRequest[]>();
    if (memberPools.length > 0) {
      const poolIds = sql.join(
        memberPools.map((p) => sql`${p}`),
        sql`, `,
      );
      for (const m of rows<{
        pool_id: string;
        user_id: string;
        name: string;
        share: number | null;
        is_organizer: boolean;
      }>(
        await tx.execute(sql`
          select c.pool_id, c.contributor_id as user_id, u.display_name as name, c.share_percentage::float as share,
                 p.organizer_id = c.contributor_id as is_organizer
          from gift_contributions c
          join gift_pools p on p.id = c.pool_id
          cross join lateral (select display_name from user_public_profiles where id = c.contributor_id offset 0) u
          where c.pool_id in (${poolIds})
          order by (p.organizer_id = c.contributor_id) desc, c.joined_at, c.id`),
      )) {
        members.set(m.pool_id, [
          ...(members.get(m.pool_id) ?? []),
          { userId: m.user_id, name: m.name, share: m.share, isOrganizer: m.is_organizer },
        ]);
      }
      // join requests are visible to the organizer only (RLS)
      for (const r of rows<{ id: string; pool_id: string; user_id: string; name: string }>(
        await tx.execute(sql`
          select jr.id, jr.pool_id, jr.user_id, u.display_name as name
          from join_requests jr
          cross join lateral (select display_name from user_public_profiles where id = jr.user_id offset 0) u
          where jr.pool_id in (${poolIds}) and jr.status = 'pending'
            -- who joined while the gift was open is not waiting any more
            and not exists (select 1 from gift_contributions c where c.pool_id = jr.pool_id and c.contributor_id = jr.user_id)
          order by jr.created_at, jr.id`),
      )) {
        requests.set(r.pool_id, [...(requests.get(r.pool_id) ?? []), { id: r.id, userId: r.user_id, name: r.name }]);
      }
    }

    const priced = (poolId: string, price: string | null): PoolMember[] => {
      const pool = members.get(poolId) ?? [];
      const amounts = poolAmounts(price, pool);
      return pool.map((m, i) => ({ ...m, amount: amounts[i] }));
    };

    return {
      list: {
        id: list.id,
        title: list.title,
        description: list.description,
        eventDate: list.event_date,
        ownerName: list.owner_name ?? "",
      },
      canReserve: list.can_reserve,
      items: items.map((i) => ({
        id: i.id,
        name: i.name,
        description: i.description,
        url: i.url,
        price: i.price,
        icon: i.icon,
        priority: i.priority,
        reservation: i.pool_id
          ? {
              poolId: i.pool_id,
              joinMode: i.join_mode!,
              role: poolRole(i),
              hasPendingRequest: !!i.has_request,
              hasApprovedRequest: !!i.has_approved,
              hasDeclinedRequest: !!i.has_declined,
              members: i.is_member ? priced(i.pool_id, i.price) : null,
              requests: i.is_organizer ? (requests.get(i.pool_id) ?? []) : [],
            }
          : null,
      })),
      finished: finished.map((f) => ({ id: f.id, name: f.name, members: priced(f.pool_id, f.price) })),
    };
  });
}

/** Reserves an item: reservation + gift pool + the reserver as organizer, in one transaction. */
export async function reserveItem(db: Db, userId: string, itemId: string): Promise<void> {
  await withUserContext(db, userId, async (tx) => {
    // a page can be older than the list: without this the refusal would be the general "not allowed"
    if (!rows(await tx.execute(sql`select 1 from list_items where id = ${itemId}`)).length) {
      throw new UserError(m.error_wish_gone());
    }
    const reservationId = rows<{ id: string }>(
      await tx.execute(sql`insert into reservations (item_id, reserved_by) values (${itemId}, ${userId}) returning id`),
    )[0].id;
    const poolId = rows<{ id: string }>(
      await tx.execute(
        sql`insert into gift_pools (reservation_id, organizer_id) values (${reservationId}, ${userId}) returning id`,
      ),
    )[0].id;
    await tx.execute(sql`insert into gift_contributions (pool_id, contributor_id) values (${poolId}, ${userId})`);
  }).catch(translate);
}

/** Joins an open pool, or asks to join an approval-required one. */
export async function joinPool(db: Db, userId: string, poolId: string): Promise<"joined" | "requested"> {
  return withUserContext(db, userId, async (tx) => {
    const pool = rows<{ join_mode: "open" | "approval_required" }>(
      await tx.execute(sql`select join_mode from gift_pools where id = ${poolId}`),
    )[0];
    if (!pool) throw new UserError(m.error_gift_gone());
    const approved =
      rows(
        await tx.execute(
          sql`select 1 from join_requests where pool_id = ${poolId} and user_id = ${userId} and status = 'approved'`,
        ),
      ).length > 0;
    if (pool.join_mode === "open" || approved) {
      await tx.execute(sql`insert into gift_contributions (pool_id, contributor_id) values (${poolId}, ${userId})`);
      return "joined" as const;
    }
    await tx.execute(sql`insert into join_requests (pool_id, user_id) values (${poolId}, ${userId})`);
    return "requested" as const;
  }).catch(translate);
}

export async function leavePool(db: Db, userId: string, poolId: string): Promise<void> {
  await withUserContext(db, userId, (tx) => tx.execute(sql`select leave_pool(${poolId})`)).catch(translate);
}

// ---- organizer controls (RLS lets only the organizer through) ----

/** RLS hides the row from whoever is not the organizer (any more): nothing happens, without an error. */
async function organizerUpdate(db: Db, userId: string, update: SQL): Promise<void> {
  const changed = await withUserContext(db, userId, async (tx) => rows(await tx.execute(update))).catch(translate);
  if (changed.length === 0) throw new UserError(m.error_nothing_changed());
}

export async function setJoinMode(
  db: Db,
  userId: string,
  poolId: string,
  mode: "open" | "approval_required",
): Promise<void> {
  await organizerUpdate(db, userId, sql`update gift_pools set join_mode = ${mode} where id = ${poolId} returning id`);
}

export async function transferOrganizer(db: Db, userId: string, poolId: string, newOrganizerId: string): Promise<void> {
  await organizerUpdate(
    db,
    userId,
    sql`update gift_pools set organizer_id = ${newOrganizerId} where id = ${poolId} returning id`,
  );
}

/** Approves or declines a join request. An approved person still joins by themselves. */
export async function decideJoinRequest(db: Db, userId: string, requestId: string, approve: boolean): Promise<void> {
  await organizerUpdate(
    db,
    userId,
    sql`update join_requests set status = ${approve ? "approved" : "declined"}, decided_at = now()
        where id = ${requestId} and status = 'pending' returning id`,
  );
}
