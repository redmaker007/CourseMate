import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * 内容过滤繁转简（202612050001）。先跑到上一条迁移，模拟生产词表里已有简体、繁体和简繁重复的词，
 * 再应用本迁移：已有词被改写成简体且去重；之后简体词能拦住繁体和简繁混写，正常繁体课程用语不受影响。
 */

const TARGET = "202612050001_content_filter_traditional_to_simplified.sql";
let db: PGlite;

async function blocked(text: string) {
  const { rows } = await db.query<{ hit: boolean }>("select public.contains_blocked_content($1) as hit", [text]);
  return rows[0].hit;
}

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
  expect(migrations).toContain(TARGET);
  for (const file of migrations.filter((name) => name < TARGET)) {
    await db.exec(await readFile(resolve(process.cwd(), "supabase/migrations", file), "utf8"));
  }

  // 本迁移之前的词表：简体、繁体、两者重复（繁体那条更早）、英文整词。
  await db.exec(`insert into public.content_filter_terms (term, match_mode, note) values
    (public.content_filter_term_key('他媽的', 'substring'), 'substring', '早的繁体'),
    (public.content_filter_term_key('他妈的', 'substring'), 'substring', '晚的简体'),
    (public.content_filter_term_key('幹你娘', 'substring'), 'substring', '只有繁体'),
    (public.content_filter_term_key('垃圾话', 'substring'), 'substring', '只有简体'),
    (public.content_filter_term_key('BadWord', 'word'), 'word', '英文');`);
  expect(await blocked("他妈的")).toBe(true);
  expect(await blocked("干你娘")).toBe(false);

  for (const file of migrations.filter((name) => name >= TARGET)) {
    await db.exec(await readFile(resolve(process.cwd(), "supabase/migrations", file), "utf8"));
  }
});

afterAll(async () => {
  await db?.close();
});

describe("内容过滤繁转简：已有词迁移与匹配", () => {
  it("已有词改写为简体，简繁重复只保留最早的一条，全部满足规范化约束", async () => {
    const { rows } = await db.query<{ term: string; match_mode: string; note: string }>(
      "select term, match_mode, note from public.content_filter_terms order by id",
    );
    expect(rows).toEqual([
      { term: "他妈的", match_mode: "substring", note: "早的繁体" },
      { term: "干你娘", match_mode: "substring", note: "只有繁体" },
      { term: "垃圾话", match_mode: "substring", note: "只有简体" },
      { term: "badword", match_mode: "word", note: "英文" },
    ]);
    const invalid = await db.query(
      "select 1 from public.content_filter_terms where term <> public.content_filter_term_key(term, match_mode)",
    );
    expect(invalid.rows).toHaveLength(0);
  });

  it("简体词拦住繁体、简繁混写和插空格的写法，原有全角、大小写规则不变", async () => {
    for (const text of ["他媽的", "他妈的", "他媽 的", "幹你娘", "干你娘", "你這垃圾話", "ＢＡＤＷＯＲＤ"]) {
      expect(await blocked(text), text).toBe(true);
    }
  });

  it("空内容和纯 ASCII 原样通过繁转简", async () => {
    const { rows } = await db.query<{ empty: string; ascii: string }>(
      "select public.content_filter_to_simplified('') as empty, public.content_filter_to_simplified('Hi, CS 300!') as ascii",
    );
    expect(rows[0]).toEqual({ empty: "", ascii: "Hi, CS 300!" });
  });

  it("正常繁体课程用语不受影响", async () => {
    for (const text of ["這門課的作業後天交", "電腦科學導論", "乾淨的程式碼", "髮型設計", "badwordsmith"]) {
      expect(await blocked(text), text).toBe(false);
    }
  });

  it("之后用繁体加词会存成简体，与已有简体词视为同一个词", async () => {
    expect((await db.query<{ key: string }>("select public.content_filter_term_key('垃圾話', 'substring') as key")).rows[0].key)
      .toBe("垃圾话");
    await expect(db.exec("insert into public.content_filter_terms (term, match_mode) values ('垃圾話', 'substring')"))
      .rejects.toThrow(/content_filter_terms_normalized/);
    const inserted = await db.query(`insert into public.content_filter_terms (term, match_mode)
      values (public.content_filter_term_key('垃圾話', 'substring'), 'substring')
      on conflict (match_mode, term) do nothing returning id`);
    expect(inserted.rows).toHaveLength(0);
  });

  it("繁转简与规范化函数都不对学生开放", async () => {
    await db.exec("set role authenticated");
    try {
      await expect(db.query("select public.content_filter_to_simplified('他媽的')")).rejects.toThrow(/permission denied/);
      await expect(db.query("select public.content_filter_normalize('他媽的')")).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec("reset role");
    }
  });
});
