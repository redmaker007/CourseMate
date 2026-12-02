/**
 * 数据库结构比对：把真实库（生产或预发）的结构清单和仓库迁移链从零建出的结构逐行比对，
 * 找出搬库、手工改库或漏跑迁移造成的差异（例如 2026-09-25 搬库丢掉的 auth.users 触发器）。
 *
 * 1. 只读导出真实库清单（在已 link 的仓库根目录运行）：
 *      npx supabase db query --linked --read-only --file scripts/schema-drift/catalog.sql --output-format json > <输出文件>
 *    不同 CLI 版本用 --linked 或 --remote 指定远端，以 `npx supabase db query --help` 为准。
 * 2. 比对：
 *      node scripts/schema-drift-check.mjs <输出文件>
 *
 * 没有差异时退出码 0，有差异时打印差异并以 1 退出。脚本本身不连接任何数据库。
 * 本地迁移链用 PGlite 运行；PGlite 会把 NOT NULL 记成约束行而 Postgres 17 不会，
 * 这类行忽略不计（是否必填已由 column 行的 notnull= 覆盖）。
 */
import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const catalogSqlPath = resolve(repoRoot, "scripts/schema-drift/catalog.sql");

// 与迁移测试相同的 Supabase 环境替身：角色、auth / storage 最小表结构和默认授权。
const SUPABASE_STUBS = `create role anon nologin; create role authenticated nologin;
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
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`;

/** 用 PGlite 从零跑完整迁移链，返回结构清单（每行一个对象）。 */
export async function buildMigrationCatalog() {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  try {
    await db.exec(SUPABASE_STUBS);
    const dir = resolve(repoRoot, "supabase/migrations");
    const files = (await readdir(dir)).filter((name) => /^\d+_.+\.sql$/.test(name)).sort();
    for (const file of files) await db.exec(await readFile(resolve(dir, file), "utf8"));
    const { rows } = await db.query(await readFile(catalogSqlPath, "utf8"));
    return rows.map((row) => row.line);
  } finally {
    await db.close();
  }
}

/** 解析 `supabase db query --output-format json` 的输出（也接受纯数组）。 */
export function parseRemoteCatalog(text) {
  const parsed = JSON.parse(text);
  const rows = Array.isArray(parsed) ? parsed : parsed.rows;
  if (!Array.isArray(rows)) throw new Error("无法识别的清单格式：需要 JSON 数组或带 rows 字段的对象");
  return rows.map((row) => (typeof row === "string" ? row : row.line));
}

const isPgliteNotNullConstraint = (line) => /^constraint \S+ NOT NULL /.test(line);

/** 逐行比对两份清单，忽略 PGlite 特有的 NOT NULL 约束行。 */
export function diffCatalogs(remoteLines, migrationLines) {
  const remote = new Set(remoteLines.filter((line) => !isPgliteNotNullConstraint(line)));
  const migration = new Set(migrationLines.filter((line) => !isPgliteNotNullConstraint(line)));
  return {
    onlyRemote: [...remote].filter((line) => !migration.has(line)).sort(),
    onlyMigrations: [...migration].filter((line) => !remote.has(line)).sort(),
    compared: remote.size,
  };
}

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error("用法：node scripts/schema-drift-check.mjs <真实库清单 JSON>");
    process.exit(2);
  }
  const remote = parseRemoteCatalog(await readFile(resolve(file), "utf8"));
  const { onlyRemote, onlyMigrations, compared } = diffCatalogs(remote, await buildMigrationCatalog());
  if (onlyRemote.length === 0 && onlyMigrations.length === 0) {
    console.log(`结构一致：共比对 ${compared} 个对象。`);
    return;
  }
  console.log(`发现 ${onlyRemote.length + onlyMigrations.length} 处差异（共比对 ${compared} 个对象）：`);
  for (const line of onlyRemote) console.log(`  只在真实库：${line}`);
  for (const line of onlyMigrations) console.log(`  只在迁移链：${line}`);
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
