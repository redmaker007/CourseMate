import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * 收回 eligible_direct_message_cleanup 的 service_role 执行权限（202611300001）。
 * 模拟生产库搬迁后多出来的授权，执行本迁移后确认：权限收回、可重复执行，
 * 且 service_role 仍能通过 preview_direct_message_cleanup（security definer）完成清理预览。
 */

const MIGRATION = "202611300001_revoke_cleanup_helper_from_service_role.sql";
const HELPER = "public.eligible_direct_message_cleanup(timestamptz)";

let db: PGlite;
let migrationSql = "";

const canExecute = async (role: string) =>
  (await db.query<{ ok: boolean }>(`select has_function_privilege('${role}', '${HELPER}', 'execute') as ok`)).rows[0]
    .ok;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon nologin; create role authenticated nologin;
    create role supabase_auth_admin nologin bypassrls; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text unique, email_confirmed_at timestamptz);
    create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id) on delete cascade);
    create table auth.identities(id uuid primary key, user_id uuid references auth.users(id) on delete cascade);
    create table auth.refresh_tokens(id serial primary key, user_id text, session_id uuid references auth.sessions(id) on delete cascade);
    create table auth.audit_log_entries(id uuid primary key default gen_random_uuid(), payload json);
    create schema storage; create table storage.objects(id uuid primary key, owner_id text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role, supabase_auth_admin;
    create publication supabase_realtime; grant usage on schema public to anon, authenticated, service_role, supabase_auth_admin;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
  const migrations = (await readdir(resolve(process.cwd(), "supabase/migrations")))
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort();
  for (const file of migrations) {
    await db.exec(await readFile(resolve(process.cwd(), "supabase/migrations", file), "utf8"));
  }
  migrationSql = await readFile(resolve(process.cwd(), "supabase/migrations", MIGRATION), "utf8");
});

afterAll(async () => {
  await db.close();
});

describe("revoke cleanup helper from service_role", () => {
  it("removes the extra grant left by the production move and stays idempotent", async () => {
    await db.exec(`grant execute on function ${HELPER} to service_role;`);
    expect(await canExecute("service_role")).toBe(true);

    await db.exec(migrationSql);
    await db.exec(migrationSql);

    for (const role of ["anon", "authenticated", "service_role"]) {
      expect(await canExecute(role)).toBe(false);
    }
  });

  it("keeps the backend cleanup preview working for service_role", async () => {
    await db.exec("set role service_role;");
    try {
      await expect(
        db.query("select * from public.eligible_direct_message_cleanup(clock_timestamp())"),
      ).rejects.toThrow(/permission denied/);
      const preview = await db.query<{ candidate_count: number }>(
        "select * from public.preview_direct_message_cleanup(clock_timestamp(), 100)",
      );
      expect(preview.rows[0].candidate_count).toBe(0);
    } finally {
      await db.exec("reset role;");
    }
  });
});
