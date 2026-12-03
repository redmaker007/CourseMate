import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * 私聊成员读取自己的 conversation_members（202612030001）。完整迁移链 + 真实 RLS：
 * 手机接口以成员身份读取私聊的已读 / 清除位置，只能读到本人那一行；
 * 对方的行、局外人、停用成员都读不到；课程群原有读取不变；迁移可重复执行。
 */

const MIGRATION = "202612030001_direct_conversation_member_self_read.sql";
const ALICE = "d1111111-1111-4111-8111-111111111111";
const BOB = "d2222222-2222-4222-8222-222222222222";
const DAVE = "d3333333-3333-4333-8333-333333333333";
const ADMIN = "d4444444-4444-4444-8444-444444444444";

type Result = { rows: Record<string, unknown>[]; error: string | null };
let db: PGlite;
let conversationId = "";
let messageId = "";

async function asUser(user: string, sql: string): Promise<Result> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${user}', false); set role authenticated;`);
  try {
    return { rows: (await db.query(sql)).rows as Record<string, unknown>[], error: null };
  } catch (error) {
    return { rows: [], error: (error as Error).message.split("\n")[0] };
  } finally {
    await db.exec("reset role");
  }
}

// 与手机接口 readMobileConversationState 相同的查询。
const ownState = (user: string, conversation = conversationId) => asUser(user,
  `select last_read_message_id::text, cleared_through_message_id::text from public.conversation_members
   where conversation_id = '${conversation}' and user_id = '${user}'`);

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
  await db.exec(`
    insert into auth.users values
      ('${ALICE}', 'alice@wisc.edu', now()), ('${BOB}', 'bob@wisc.edu', now()),
      ('${DAVE}', 'dave@wisc.edu', now()), ('${ADMIN}', 'admin@wisc.edu', now());
    insert into public.profiles (id, display_name) values
      ('${ALICE}', 'Alice'), ('${BOB}', 'Bob'), ('${DAVE}', 'Dave'), ('${ADMIN}', 'Admin');
    insert into public.platform_roles (user_id, role) values ('${ADMIN}', 'admin');
  `);
  const request = await asUser(ALICE, `select request_id::text from public.send_friend_request('${BOB}', 'hi')`);
  if (request.error) throw new Error(request.error);
  const accepted = await asUser(BOB, `select conversation_id::text from public.respond_to_friend_request('${request.rows[0].request_id}', 'accept')`);
  if (accepted.error) throw new Error(accepted.error);
  conversationId = String(accepted.rows[0].conversation_id);
  const sent = await asUser(BOB, `select message_id::text from public.send_conversation_message('${conversationId}', 'hello alice', gen_random_uuid())`);
  if (sent.error) throw new Error(sent.error);
  messageId = String(sent.rows[0].message_id);
});

afterAll(async () => {
  await db?.close();
});

describe("私聊成员读取自己的已读与清除位置", () => {
  it("双方都能读到自己那一行，已读位置随标记已读更新", async () => {
    expect((await ownState(ALICE)).rows).toEqual([{ last_read_message_id: null, cleared_through_message_id: null }]);
    expect((await ownState(BOB)).rows).toHaveLength(1);

    const read = await asUser(ALICE, `select public.mark_direct_conversation_read('${conversationId}', ${messageId}) as status`);
    expect(read.error).toBeNull();
    expect((await ownState(ALICE)).rows).toEqual([{ last_read_message_id: messageId, cleared_through_message_id: null }]);
  });

  it("读不到对方的那一行，局外人什么也读不到", async () => {
    expect((await asUser(ALICE, `select user_id from public.conversation_members where conversation_id = '${conversationId}'`)).rows)
      .toEqual([{ user_id: ALICE }]);
    expect((await asUser(DAVE, `select user_id from public.conversation_members where conversation_id = '${conversationId}'`)).rows)
      .toEqual([]);
  });

  it("停用后读不到自己的私聊状态", async () => {
    const suspended = await asUser(ADMIN, `select public.admin_suspend_member('${ALICE}', null) as status`);
    expect(suspended.rows).toEqual([{ status: "suspended" }]);
    expect((await ownState(ALICE)).rows).toEqual([]);
    await asUser(ADMIN, `select public.admin_unsuspend_member('${ALICE}')`);
    expect((await ownState(ALICE)).rows).toHaveLength(1);
  });

  it("迁移可重复执行，策略只有一条", async () => {
    await db.exec(await readFile(resolve(process.cwd(), "supabase/migrations", MIGRATION), "utf8"));
    const policies = await db.query<{ policyname: string }>(
      "select policyname from pg_policies where schemaname = 'public' and tablename = 'conversation_members' order by policyname",
    );
    expect(policies.rows.map((row) => row.policyname)).toEqual([
      "conversation_members_select_course_member",
      "conversation_members_select_own_direct",
    ]);
    expect((await ownState(BOB)).rows).toHaveLength(1);
  });
});
