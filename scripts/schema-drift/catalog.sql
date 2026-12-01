-- 数据库结构清单：每行描述一个对象，生产库和本地迁移链各跑一次再逐行比对。
-- 只读；覆盖 public 的表、字段、RLS、策略、函数（定义、权限、安全设置）、
-- 触发器（含 auth.users 上调用 public 函数的触发器）、索引、约束、实时推送、序列和类型。
-- 用法见 docs/runbooks/migrate-supabase-project.md 第 5 步。
with roles(r) as (values ('anon'), ('authenticated'), ('service_role'), ('supabase_auth_admin')),
pub_tables as (
  select c.oid, c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
),
pub_funcs as (
  select p.oid, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig,
         p.prosecdef, coalesce(array_to_string(p.proconfig, ','), '') as cfg, p.provolatile
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind in ('f', 'p')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
)
select line from (
  select 'table ' || relname || ' kind=' || relkind::text || ' rls=' || relrowsecurity::text || ' force=' || relforcerowsecurity::text as line from pub_tables
  union all
  select 'column ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
         || ' notnull=' || a.attnotnull::text || ' default=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
  from pub_tables c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
  union all
  select 'tablepriv ' || t.relname || ' ' || roles.r || ' '
         || has_table_privilege(roles.r, t.oid, 'select')::text || '/' || has_table_privilege(roles.r, t.oid, 'insert')::text || '/'
         || has_table_privilege(roles.r, t.oid, 'update')::text || '/' || has_table_privilege(roles.r, t.oid, 'delete')::text
  from pub_tables t cross join roles
  union all
  select 'policy ' || tablename || '.' || policyname || ' ' || cmd || ' ' || permissive::text || ' roles=' || array_to_string(roles, ',')
         || ' using=' || coalesce(qual, '') || ' check=' || coalesce(with_check, '')
  from pg_policies where schemaname = 'public'
  union all
  select 'func ' || sig || ' secdef=' || prosecdef::text || ' vol=' || provolatile::text || ' cfg=' || cfg from pub_funcs
  union all
  select 'funcpriv ' || f.sig || ' ' || roles.r || '=' || has_function_privilege(roles.r, f.oid, 'execute')::text
  from pub_funcs f cross join roles
  union all
  select 'funcbody ' || sig || ' md5=' || md5(regexp_replace(pg_get_functiondef(oid), '\s+', ' ', 'g')) from pub_funcs
  union all
  select 'trigger ' || n.nspname || '.' || c.relname || '.' || t.tgname || ' enabled=' || t.tgenabled::text || ' fn=' || t.tgfoid::regproc::text
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
  where not t.tgisinternal and (n.nspname = 'public' or t.tgfoid::regproc::text like 'public.%' or t.tgfoid::regproc::text not like '%.%')
  union all
  select 'index ' || indexname || ' ' || regexp_replace(indexdef, '\s+', ' ', 'g') from pg_indexes where schemaname = 'public'
  union all
  select 'constraint ' || c.relname || '.' || k.conname || ' ' || pg_get_constraintdef(k.oid)
  from pg_constraint k join pub_tables c on c.oid = k.conrelid
  union all
  select 'publication ' || pubname || ' ' || schemaname || '.' || tablename from pg_publication_tables where pubname = 'supabase_realtime'
  union all
  select 'sequence ' || sequencename from pg_sequences where schemaname = 'public'
  union all
  select 'type ' || t.typname || ' ' || t.typtype::text from pg_type t join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = 'public' and t.typtype in ('e', 'd', 'c') and not exists (select 1 from pg_class c where c.reltype = t.oid)
) x order by line;
