import type { Db } from "./db/client";
import {
  UserError,
  addItem,
  createList,
  deleteList,
  createShareLink,
  decideJoinRequest,
  inviteByEmail,
  joinPool,
  leaveList,
  leavePool,
  markItemReceived,
  removeItem,
  removeMember,
  reserveItem,
  revokeShareLink,
  setJoinMode,
  setShare,
  setSplitMode,
  transferOrganizer,
  updateItem,
  updateList,
  type Mailing,
  type ReceivedGift,
} from "./services/wishlist";

export type CommandResult =
  | { ok: true; message?: string; redirectTo?: string; received?: ReceivedGift }
  | { ok: false; message: string };

type Form = Record<string, unknown>;
const text = (form: Form, key: string) => (typeof form[key] === "string" ? (form[key] as string) : "");
const oneOf = <T extends string>(value: string, allowed: readonly T[]): T => {
  if (!(allowed as readonly string[]).includes(value)) throw new UserError("That is not a valid choice.");
  return value as T;
};

/**
 * Dispatches a form command on behalf of the signed-in user. Every command ends
 * in a service call that runs through `withUserContext`, so RLS has the final
 * word; this layer only maps form fields to service calls and `UserError`s to
 * messages. Unexpected errors are rethrown (and become a 500), never shown.
 */
export async function runCommand(db: Db, userId: string, form: Form, mailing?: Mailing): Promise<CommandResult> {
  const cmd = text(form, "cmd");
  try {
    switch (cmd) {
      case "createList": {
        const id = await createList(db, userId, {
          title: form.title,
          description: form.description,
          eventDate: form.eventDate,
        });
        return { ok: true, redirectTo: `/lists/${id}/` };
      }
      // ---- owner ----
      case "deleteList":
        await deleteList(db, userId, text(form, "listId"));
        return { ok: true, redirectTo: "/" };
      case "editList":
        await updateList(db, userId, text(form, "listId"), {
          title: form.title,
          description: form.description,
          eventDate: form.eventDate,
        });
        return { ok: true, message: "List saved." };
      case "editItem":
        await updateItem(db, userId, text(form, "itemId"), form);
        return { ok: true, message: "Wish saved." };
      case "addItem":
        await addItem(db, userId, text(form, "listId"), form);
        return { ok: true };
      case "removeItem":
        await removeItem(db, userId, text(form, "itemId"));
        return { ok: true, message: "Wish removed." };
      case "receive":
        return {
          ok: true,
          message: "Marked as received.",
          received: await markItemReceived(db, userId, text(form, "itemId")),
        };
      case "createLink":
        await createShareLink(db, userId, text(form, "listId"));
        return { ok: true };
      case "invite":
        if (!mailing) throw new UserError("Unknown action.");
        await inviteByEmail(db, userId, text(form, "listId"), form.email, mailing);
        return { ok: true, message: "Invitation sent." };
      case "revokeLink":
        await revokeShareLink(db, userId, text(form, "linkId"));
        return { ok: true, message: "The link no longer works." };
      case "removeMember":
        await removeMember(db, userId, text(form, "listId"), text(form, "userId"));
        return { ok: true, message: "Removed from the list." };
      // ---- guest ----
      case "reserve":
        await reserveItem(db, userId, text(form, "itemId"));
        return { ok: true, message: "Reserved. You are organizing this gift." };
      case "joinPool": {
        const result = await joinPool(db, userId, text(form, "poolId"));
        return { ok: true, message: result === "joined" ? "You joined the gift." : "Request sent to the organizer." };
      }
      case "leavePool":
        await leavePool(db, userId, text(form, "poolId"));
        return { ok: true, message: "You left the gift." };
      case "leaveList":
        await leaveList(db, userId, text(form, "listId"));
        return { ok: true, redirectTo: "/" };
      // ---- organizer ----
      case "joinMode":
        await setJoinMode(
          db,
          userId,
          text(form, "poolId"),
          oneOf(text(form, "mode"), ["open", "approval_required"] as const),
        );
        return { ok: true };
      case "splitMode":
        await setSplitMode(db, userId, text(form, "poolId"), oneOf(text(form, "mode"), ["auto", "manual"] as const));
        return { ok: true };
      case "share":
        await setShare(db, userId, text(form, "poolId"), text(form, "userId"), form.percent);
        return { ok: true };
      case "decide":
        await decideJoinRequest(db, userId, text(form, "requestId"), text(form, "decision") === "approve");
        return { ok: true };
      case "transfer":
        await transferOrganizer(db, userId, text(form, "poolId"), text(form, "userId"));
        return { ok: true, message: "You handed the gift over to a new organizer." };
      default:
        throw new UserError("Unknown action.");
    }
  } catch (e) {
    if (e instanceof UserError) return { ok: false, message: e.message };
    // malformed ids (not a uuid) are the client's mistake, not a server fault
    const code = (e as { cause?: { code?: string } })?.cause?.code;
    if (code === "22P02") return { ok: false, message: "That item does not exist." };
    throw e;
  }
}
