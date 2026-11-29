import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, describe, expect, it } from "vitest";

/**
 * 恢复 auth.users 触发器（202611290001）。模拟生产库 09-25 搬迁后的状态：
 * 完整迁移链跑完后删掉两个触发器，期间有新用户确认了邮箱却没有成员账号；
 * 再执行本迁移，确认触发器回来、缺失的成员账号补上、可重复执行。
 */

const MIGRATION = "202611290001_restore_auth_user_triggers.sql";
const BOUND = "a1111111-1111-4111-8111-111111111111";
const ORPHAN = "a2222222-2222-4222-8222-222222222222";
const OUTSIDER = "a3333333-3333-4333-8333-333333333333";
const PENDING = "a4444444-4444-4444-8444-444444444444";
const LATER = "a5555555-5555-4555-8555-555555555555";

let db: PGlite;
let migrationSql = "";

const triggers = async () =>
  (
    await db.query<{ tgname: string }>(
      "select tgname from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal order by tgname",
    )
  ).rows.map((row) => row.tgname);
const schoolOf = async (user: string) =>
  (await db.query<{ school_id: string }>(`select school_id from public.member_accounts where user_id = '${user}'`))
    .rows[0]?.school_id ?? null;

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

  // 搬迁前注册的成员：触发器还在，正常绑定。
  await db.exec(`insert into auth.users values ('${BOUND}', 'bound@wisc.edu', now());`);
  // 模拟搬迁丢失触发器后的生产状态。
  await db.exec(`
    drop trigger bind_member_account_after_email_confirmation on auth.users;
    drop trigger reject_course_mate_auth_email_change on auth.users;
    insert into auth.users values
      ('${ORPHAN}', 'Student+AppReview@WISC.edu', now()),
      ('${OUTSIDER}', 'someone@gmail.com', now()),
      ('${PENDING}', 'pending@wisc.edu', null);
  `);
});

afterAll(async () => {
  await db?.close();
});

describe("恢复 auth.users 触发器（202611290001）", () => {
  it("迁移前复现生产问题：确认了邮箱也没有成员账号，可以改登录邮箱", async () => {
    expect(await triggers()).not.toContain("bind_member_account_after_email_confirmation");
    expect(await schoolOf(ORPHAN)).toBeNull();
    await db.exec(`update auth.users set email = 'moved@wisc.edu' where id = '${BOUND}'`);
    await db.exec(`update auth.users set email = 'bound@wisc.edu' where id = '${BOUND}'`);
  });

  it("执行后两个触发器都回来，期间确认邮箱的学校成员被补登记", async () => {
    await db.exec(migrationSql);
    expect(await triggers()).toEqual(
      expect.arrayContaining([
        "bind_member_account_after_email_confirmation",
        "reject_course_mate_auth_email_change",
      ]),
    );
    expect(await schoolOf(ORPHAN)).toBe("uw-madison");
    expect(await schoolOf(BOUND)).toBe("uw-madison");
  });

  it("补登记不放宽准入：非开放学校的域名、未确认邮箱的用户都不登记", async () => {
    expect(await schoolOf(OUTSIDER)).toBeNull();
    expect(await schoolOf(PENDING)).toBeNull();
  });

  it("恢复后新用户确认邮箱即绑定，改登录邮箱被拒绝", async () => {
    await db.exec(`update auth.users set email_confirmed_at = now() where id = '${PENDING}'`);
    expect(await schoolOf(PENDING)).toBe("uw-madison");
    await db.exec(`insert into auth.users values ('${LATER}', 'later@wisc.edu', now())`);
    expect(await schoolOf(LATER)).toBe("uw-madison");
    await expect(
      db.exec(`update auth.users set email = 'other@gmail.com' where id = '${LATER}'`),
    ).rejects.toThrow(/login email is not supported/);
  });

  it("可以重复执行，不重复建触发器、不改动已有绑定", async () => {
    const before = await db.query("select user_id, school_id from public.member_accounts order by user_id");
    await db.exec(migrationSql);
    const after = await db.query("select user_id, school_id from public.member_accounts order by user_id");
    expect(after.rows).toEqual(before.rows);
    const names = await triggers();
    expect(names.filter((name) => name === "bind_member_account_after_email_confirmation")).toHaveLength(1);
    expect(names.filter((name) => name === "reject_course_mate_auth_email_change")).toHaveLength(1);
  });
});
