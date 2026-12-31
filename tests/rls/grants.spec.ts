/**
 * The exact rights of the two application roles, read from the catalog. A new
 * table, column or function must show up here together with the code that needs it.
 */
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetTestDb, testUrls } from "../helpers/db";

const urls = testUrls();
const owner = new Pool({ connectionString: urls.migrator });
const rows = async <T>(text: string) => (await owner.query(text)).rows as T[];

const all = "delete,insert,select,update";

beforeAll(async () => {
  await resetTestDb(urls.migrator);
}, 120_000);

afterAll(async () => {
  await owner.end();
});

describe("rights of the application roles", () => {
  it("every table has row level security", async () => {
    expect(
      await rows(
        "select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity",
      ),
    ).toEqual([]);
  });

  it("table rights", async () => {
    const grants = await rows<{ grantee: string; relname: string; rights: string }>(`
      select r as grantee, c.relname, string_agg(lower(p), ',' order by p) as rights
      from unnest(array['mochi_app','mochi_auth']) r, pg_class c,
           unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m') and has_table_privilege(r, c.oid, p)
      group by r, c.relname`);
    expect(Object.fromEntries(grants.map((g) => [`${g.grantee} ${g.relname}`, g.rights]))).toEqual({
      "mochi_app activity_events": "select",
      "mochi_app gift_contributions": "insert,select",
      "mochi_app gift_pools": "select",
      "mochi_app join_requests": "insert,select",
      "mochi_app list_items": all,
      "mochi_app list_shares": "insert,select,update",
      "mochi_app lists": all,
      "mochi_app notices": "select",
      "mochi_app reservations": "insert,select",
      "mochi_app user_public_profiles": "select",
      "mochi_app users": "select",
      "mochi_auth accounts": all,
      "mochi_auth passkeys": all,
      "mochi_auth sessions": all,
      "mochi_auth users": all,
      "mochi_auth verifications": all,
    });
  });

  it("rights on single columns", async () => {
    const grants = await rows<{ grantee: string; relname: string; right: string; columns: string }>(`
      select r as grantee, c.relname, lower(p) as right, string_agg(a.attname, ',' order by a.attname) as columns
      from unnest(array['mochi_app','mochi_auth']) r, pg_class c, pg_attribute a,
           unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) p
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m')
        and a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        and has_column_privilege(r, c.oid, a.attnum, p) and not has_table_privilege(r, c.oid, p)
      group by r, c.relname, p`);
    expect(Object.fromEntries(grants.map((g) => [`${g.grantee} ${g.right} ${g.relname}`, g.columns]))).toEqual({
      "mochi_app insert gift_pools": "organizer_id,reservation_id",
      "mochi_app update gift_pools": "join_mode,organizer_id",
      "mochi_app update join_requests": "decided_at,status",
      "mochi_app update users": "display_name,locale,locale_chosen,name_card_closed,updated_at",
    });
  });

  it("functions they may run; nobody else may run any", async () => {
    const grants = await rows<{ grantee: string; functions: string[] }>(`
      select r as grantee, array_agg(p.proname::text order by p.proname) as functions
      from unnest(array['mochi_app','mochi_auth','public']) r, pg_proc p
      where p.pronamespace = 'public'::regnamespace and has_function_privilege(r, p.oid, 'EXECUTE')
      group by r`);
    expect(Object.fromEntries(grants.map((g) => [g.grantee, g.functions]))).toEqual({
      mochi_app: [
        "accept_share_token",
        "can_join_pool",
        "can_reserve_item",
        "current_app_user_id",
        "erase_my_account",
        "guest_count_items_by_token",
        "guest_view_list_by_token",
        "invite_by_email",
        "is_invitation_token",
        "is_item_guest",
        "is_list_guest",
        "is_list_owner",
        "is_pool_guest",
        "is_pool_member",
        "is_pool_organizer",
        "is_reservation_guest",
        "leave_list",
        "leave_pool",
        "mark_item_received",
        "remove_list_member",
      ],
      mochi_auth: ["take_notice_mails"],
    });
  });

  it("neither role can create anything or bypass the policies", async () => {
    const roles = await rows(`
      select rolname, rolsuper or rolbypassrls or rolcreaterole or rolcreatedb as powerful,
             has_database_privilege(rolname, current_database(), 'TEMP') as temp,
             has_database_privilege(rolname, current_database(), 'CREATE') as database_create,
             has_schema_privilege(rolname, 'public', 'CREATE') as schema_create
      from pg_roles where rolname in ('mochi_app','mochi_auth') order by rolname`);
    const none = { powerful: false, temp: false, database_create: false, schema_create: false };
    expect(roles).toEqual([
      { rolname: "mochi_app", ...none },
      { rolname: "mochi_auth", ...none },
    ]);
  });
});
