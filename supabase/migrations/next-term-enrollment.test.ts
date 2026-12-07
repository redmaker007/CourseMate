import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * 加课可选「当前学期 + 下学期」（202612060001，ADR-0014）。按真实顺序跑完整迁移链，
 * 用真实角色验证：下学期由管理员开放、开放后能加入并正常建群、关掉会归档、切换学期时
 * 下学期自动收口，以及管理员保存单门课会同时写入两个学期。
 * 各用例按顺序共享状态（同一个数据库），顺序即学期的实际演变。
 */

const ALICE = "e1111111-1111-4111-8111-111111111111"; // wisc 学生
const ADMIN = "e9999999-9999-4999-8999-999999999999"; // 平台管理员

type Result = { rows: Record<string, unknown>[]; error: string | null };
let db: PGlite;

async function as(user: string, sql: string): Promise<Result> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${user}', false); set role authenticated;`);
  try {
    return { rows: (await db.query(sql)).rows as Record<string, unknown>[], error: null };
  } catch (error) {
    return { rows: [], error: (error as Error).message.split("\n")[0] };
  } finally {
    await db.exec("reset role");
  }
}

async function ok(user: string, sql: string) {
  const result = await as(user, sql);
  if (result.error) throw new Error(result.error);
  return result.rows;
}

async function courseId(code: string, term: string) {
  const { rows } = await db.query<{ id: string }>(
    `select id::text from public.courses where school_id = 'uw-madison' and code = '${code}' and term = '${term}'`,
  );
  return rows[0]?.id;
}

async function archivedAt(course: string) {
  const { rows } = await db.query<{ archived_at: string | null }>(
    `select c.archived_at from public.course_conversations l
     join public.conversations c on c.id = l.conversation_id where l.course_id = '${course}'`,
  );
  return rows[0]?.archived_at;
}

const join = (course: string) => as(ALICE, `insert into public.course_members (course_id) values ('${course}')`);
const dashboard = async () =>
  (await ok(ALICE, "select code, term, archived, upcoming from public.get_dashboard_courses('uw-madison') order by term, code"))
    .map((row) => `${row.code}@${row.term}:${row.archived ? "archived" : row.upcoming ? "upcoming" : "current"}`);
const terms = async () =>
  (await db.query<{ current_term: string; next_term: string | null }>(
    "select current_term, next_term from public.school_term_settings where school_id = 'uw-madison'",
  )).rows[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon nologin; create role authenticated nologin;
    create role supabase_auth_admin nologin bypassrls; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text unique, email_confirmed_at timestamptz);
    create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id) on delete cascade);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    create publication supabase_realtime; grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
  const migrations = (await readdir(resolve(process.cwd(), "supabase/migrations")))
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort();
  for (const file of migrations) {
    await db.exec(await readFile(resolve(process.cwd(), "supabase/migrations", file), "utf8"));
  }
  await db.exec(`
    insert into auth.users values ('${ALICE}', 'alice@wisc.edu', now()), ('${ADMIN}', 'admin@wisc.edu', now());
    insert into public.profiles (id, display_name, major, grad_year) values
      ('${ALICE}', 'Alice', 'CS', 2027), ('${ADMIN}', 'Admin', 'CS', 2027);
    insert into public.platform_roles (user_id, role) values ('${ADMIN}', 'admin');
    delete from public.courses where school_id = 'uw-madison';
    delete from public.course_catalog where school_id = 'uw-madison';
    insert into public.course_catalog (school_id, code, subject, number, title) values
      ('uw-madison', 'NT 100', 'NT', '100', 'Next Term Intro'),
      ('uw-madison', 'NT 200', 'NT', '200', 'Next Term Advanced');
    update public.school_term_settings set current_term = '2026-fall', next_term = null where school_id = 'uw-madison';
  `);
  await ok(ADMIN, "select * from public.admin_materialize_catalog('uw-madison')");
});

afterAll(async () => {
  await db?.close();
});

describe("下学期：开放、加入、关闭、切换", () => {
  it("没开放下学期时只有当前学期一行物化结果，下学期的课加不进去", async () => {
    expect(await terms()).toEqual({ current_term: "2026-fall", next_term: null });
    await db.exec(`insert into public.courses (school_id, code, title, term) values ('uw-madison', 'NT 100', 'Next Term Intro', '2027-spring')`);
    const result = await join(await courseId("NT 100", "2027-spring"));
    expect(result.error).toMatch(/row-level security/);
    await db.exec(`delete from public.courses where school_id = 'uw-madison' and term = '2027-spring'`);
  });

  it("下学期必须晚于当前学期，格式不对、与现状相同都拒绝；学生不能设置", async () => {
    for (const bad of ["2026-spring", "2026-fall", "2027-spr"]) {
      expect((await as(ADMIN, `select * from public.admin_set_next_term('uw-madison', '${bad}')`)).error, bad).not.toBeNull();
    }
    expect((await as(ADMIN, "select * from public.admin_set_next_term('uw-madison', '')")).error).toMatch(/下学期已经是 未开放/);
    expect((await as(ALICE, "select * from public.admin_set_next_term('uw-madison', '2027-spring')")).error).not.toBeNull();
    expect((await as(ALICE, "update public.school_term_settings set next_term = '2027-spring'")).error).toMatch(/permission denied/);
    await expect(db.exec("update public.school_term_settings set next_term = '2026-spring' where school_id = 'uw-madison'"))
      .rejects.toThrow(/school_term_settings_next_after_current/);
  });

  it("管理员开放下学期：建出下学期课程并写审计，学生能加入、能退出，新群是活跃的", async () => {
    const materialized = await ok(ADMIN, "select * from public.admin_set_next_term('uw-madison', ' 2027-SPRING ')");
    expect(materialized).toEqual([{ materialized_term: "2027-spring", created_count: 2, existing_count: 0, invalid_count: 0 }]);
    expect(await terms()).toEqual({ current_term: "2026-fall", next_term: "2027-spring" });
    const { rows: audit } = await db.query("select action, details from public.admin_audit_log order by id desc limit 1");
    expect(audit[0]).toEqual({ action: "term.set_next", details: { from: null, to: "2027-spring" } });

    expect((await join(await courseId("NT 100", "2026-fall"))).error).toBeNull();
    const spring = await courseId("NT 100", "2027-spring");
    expect((await join(spring)).error).toBeNull();
    expect(await archivedAt(spring)).toBeNull();
    expect(await dashboard()).toEqual(["NT 100@2026-fall:current", "NT 100@2027-spring:upcoming"]);

    const springTwo = await courseId("NT 200", "2027-spring");
    expect((await join(springTwo)).error).toBeNull();
    expect((await as(ALICE, `delete from public.course_members where course_id = '${springTwo}' returning course_id`)).rows).toHaveLength(1);
  });

  it("物化对两个开放学期各返回一行", async () => {
    const rows = await ok(ADMIN, "select * from public.admin_materialize_catalog('uw-madison')");
    expect(rows.map((row) => row.materialized_term)).toEqual(["2026-fall", "2027-spring"]);
    expect(rows.every((row) => row.created_count === 0 && row.existing_count === 2)).toBe(true);
  });

  it("管理员保存单门课会同时写入两个开放学期", async () => {
    expect(await ok(ADMIN, "select public.admin_save_catalog_course('uw-madison', 'NT 300', 'Next Term Seminar') as outcome"))
      .toEqual([{ outcome: "created" }]);
    expect(await courseId("NT 300", "2026-fall")).toBeDefined();
    expect(await courseId("NT 300", "2027-spring")).toBeDefined();
    expect(await ok(ADMIN, "select public.admin_save_catalog_course('uw-madison', 'NT 300', 'Renamed Seminar') as outcome"))
      .toEqual([{ outcome: "updated" }]);
    const { rows } = await db.query("select distinct title from public.courses where code = 'NT 300'");
    expect(rows).toEqual([{ title: "Renamed Seminar" }]);
  });

  it("管理员学校列表带出下学期", async () => {
    const rows = await ok(ADMIN, "select school_id, current_term, next_term from public.admin_list_schools() where school_id = 'uw-madison'");
    expect(rows).toEqual([{ school_id: "uw-madison", current_term: "2026-fall", next_term: "2027-spring" }]);
  });

  it("关闭下学期：已加入的下学期群归档为只读，不能再加入；重新开放后恢复", async () => {
    expect(await ok(ADMIN, "select * from public.admin_set_next_term('uw-madison', null)")).toEqual([]);
    const spring = await courseId("NT 100", "2027-spring");
    expect(await archivedAt(spring)).not.toBeNull();
    expect(await dashboard()).toEqual(["NT 100@2026-fall:current", "NT 100@2027-spring:archived"]);
    expect((await join(await courseId("NT 200", "2027-spring"))).error).toMatch(/row-level security/);

    await ok(ADMIN, "select * from public.admin_set_next_term('uw-madison', '2027-spring')");
    expect(await archivedAt(spring)).toBeNull();
    expect(await dashboard()).toEqual(["NT 100@2026-fall:current", "NT 100@2027-spring:upcoming"]);
  });

  it("切换到下学期：下学期变成当前学期并清空，旧学期归档，提前进的群保持活跃", async () => {
    await ok(ADMIN, "select * from public.admin_set_current_term('uw-madison', '2027-spring')");
    expect(await terms()).toEqual({ current_term: "2027-spring", next_term: null });
    expect(await archivedAt(await courseId("NT 100", "2027-spring"))).toBeNull();
    expect(await archivedAt(await courseId("NT 100", "2026-fall"))).not.toBeNull();
    expect(await dashboard()).toEqual(["NT 100@2026-fall:archived", "NT 100@2027-spring:current"]);
  });

  it("切换到比下学期早的学期时，下学期保留", async () => {
    await ok(ADMIN, "select * from public.admin_set_next_term('uw-madison', '2027-fall')");
    await ok(ADMIN, "select * from public.admin_set_current_term('uw-madison', '2027-summer')");
    expect(await terms()).toEqual({ current_term: "2027-summer", next_term: "2027-fall" });
    const { rows: audit } = await db.query<{ details: unknown }>("select details from public.admin_audit_log where action = 'term.switch' order by id desc limit 1");
    expect(audit[0].details).toEqual({ from: "2027-spring", to: "2027-summer", previous_next: "2027-fall" });
  });

  it("学期排序：同年 winter < spring < summer < fall，跨年按年份", async () => {
    const { rows } = await db.query<{ ok: boolean }>(`select
      public.term_rank('2027-winter') < public.term_rank('2027-spring')
      and public.term_rank('2027-summer') < public.term_rank('2027-fall')
      and public.term_rank('2026-fall') < public.term_rank('2027-winter')
      and public.term_rank('bad') is null as ok`);
    expect(rows[0].ok).toBe(true);
    expect((await as(ALICE, "select public.term_rank('2027-fall')")).error).toMatch(/permission denied/);
  });
});
