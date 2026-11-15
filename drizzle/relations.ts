import { defineRelations } from "drizzle-orm";
import * as schema from "./schema";

/**
 * Drizzle v1 relations. The foreign-key side holds `from`; one-to-one links
 * (reservation <-> gift pool, user <-> subscription) are declared on the side
 * that owns the foreign key and mirrored with `r.one` on the other side.
 *
 * NOTE: these relations are a typing/query convenience only. Owner/guest
 * separation is enforced by separate queries plus RLS, never by `with: {...}`.
 */
export const relations = defineRelations(schema, (r) => ({
  users: {
    ownedLists: r.many.lists({ from: r.users.id, to: r.lists.ownerId }),
    listShares: r.many.listShares({ from: r.users.id, to: r.listShares.userId }),
    reservations: r.many.reservations({
      from: r.users.id,
      to: r.reservations.reservedBy,
    }),
    organizedPools: r.many.giftPools({
      from: r.users.id,
      to: r.giftPools.organizerId,
    }),
    contributions: r.many.giftContributions({
      from: r.users.id,
      to: r.giftContributions.contributorId,
    }),
    subscription: r.one.subscriptions({
      from: r.users.id,
      to: r.subscriptions.userId,
    }),
  },
  lists: {
    owner: r.one.users({ from: r.lists.ownerId, to: r.users.id }),
    items: r.many.listItems({ from: r.lists.id, to: r.listItems.listId }),
    shares: r.many.listShares({ from: r.lists.id, to: r.listShares.listId }),
    activityEvents: r.many.activityEvents({
      from: r.lists.id,
      to: r.activityEvents.listId,
    }),
  },
  listItems: {
    list: r.one.lists({ from: r.listItems.listId, to: r.lists.id }),
    reservations: r.many.reservations({
      from: r.listItems.id,
      to: r.reservations.itemId,
    }),
    activityEvents: r.many.activityEvents({
      from: r.listItems.id,
      to: r.activityEvents.itemId,
    }),
  },
  listShares: {
    list: r.one.lists({ from: r.listShares.listId, to: r.lists.id }),
    user: r.one.users({ from: r.listShares.userId, to: r.users.id }),
  },
  reservations: {
    item: r.one.listItems({ from: r.reservations.itemId, to: r.listItems.id }),
    reservedByUser: r.one.users({
      from: r.reservations.reservedBy,
      to: r.users.id,
    }),
    giftPool: r.one.giftPools({
      from: r.reservations.id,
      to: r.giftPools.reservationId,
    }),
  },
  giftPools: {
    reservation: r.one.reservations({
      from: r.giftPools.reservationId,
      to: r.reservations.id,
    }),
    organizer: r.one.users({ from: r.giftPools.organizerId, to: r.users.id }),
    joinRequests: r.many.joinRequests({
      from: r.giftPools.id,
      to: r.joinRequests.poolId,
    }),
    contributions: r.many.giftContributions({
      from: r.giftPools.id,
      to: r.giftContributions.poolId,
    }),
  },
  joinRequests: {
    pool: r.one.giftPools({ from: r.joinRequests.poolId, to: r.giftPools.id }),
    user: r.one.users({ from: r.joinRequests.userId, to: r.users.id }),
  },
  giftContributions: {
    pool: r.one.giftPools({
      from: r.giftContributions.poolId,
      to: r.giftPools.id,
    }),
    contributor: r.one.users({
      from: r.giftContributions.contributorId,
      to: r.users.id,
    }),
  },
  activityEvents: {
    list: r.one.lists({ from: r.activityEvents.listId, to: r.lists.id }),
    actor: r.one.users({ from: r.activityEvents.actorId, to: r.users.id }),
    item: r.one.listItems({
      from: r.activityEvents.itemId,
      to: r.listItems.id,
    }),
  },
  subscriptions: {
    user: r.one.users({ from: r.subscriptions.userId, to: r.users.id }),
  },
}));
