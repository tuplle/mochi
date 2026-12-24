import type { RequestHandler } from "@qwik.dev/router";
import { getAuthPool } from "~/lib/auth.server";
import { getDb } from "~/lib/db/server";
import { loginUrl } from "~/lib/redirect";
import { exportAccount } from "~/lib/services/account";
import { currentUserId } from "~/lib/session";

export const onGet: RequestHandler = async (ev) => {
  const userId = currentUserId(ev);
  if (!userId) throw ev.redirect(302, loginUrl("/account/"));
  const data = await exportAccount(getDb(ev.env), getAuthPool(ev.env), userId);
  ev.headers.set("content-disposition", 'attachment; filename="mochi-export.json"');
  ev.headers.set("cache-control", "no-store");
  ev.json(200, data);
};
