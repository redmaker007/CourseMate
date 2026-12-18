-- 加课可选「当前学期 + 下学期」（2026-12-06 用户选方案 B，见 ADR-0014）。
--
-- 之前每所学校只有一个 current_term，学生只能加入当前学期的课，选下学期课时没法提前进群。
-- 本迁移：
--   1. school_term_settings 增加可空的 next_term，必须晚于 current_term（term_rank 比较）。
--   2. 「开放学期」= current_term 与 next_term。加入、退出课程的 RLS 改为开放学期都可以。
--   3. 课程群归档规则改为：课程学期不在开放学期里才归档；修改 next_term 也会触发同步。
--      下学期的群在下学期开始前就是活跃的，可以正常聊天。
--   4. get_dashboard_courses 增加 upcoming 列（属于下学期、未归档），archived 按开放学期计算。
--   5. 物化课表对每个开放学期各做一次；管理员保存单门课也同时写入两个学期。
--   6. admin_set_current_term：新当前学期不早于原 next_term 时清空 next_term；
--      新增 admin_set_next_term（传空清除）；admin_list_schools 增加 next_term。
-- 好友页、按邮箱找人里的「共同课程」仍只算当前学期，不在本次范围（见 ADR-0014）。
-- 迁移前后旧前端都能用：旧前端只读 current_term，不认识 next_term；next_term 默认空，行为与之前一致。
begin;

-- ---------------------------------------------------------------------------
-- 1. 学期排序与 next_term
-- ---------------------------------------------------------------------------
-- '2027-winter' 指 2027 年初（季度制学校的冬季学期），排在同年 spring 之前。
create or replace function public.term_rank(term text)
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when term ~ '^[0-9]{4}-(winter|spring|summer|fall)$' then
      pg_catalog.split_part(term, '-', 1)::integer * 10 + case pg_catalog.split_part(term, '-', 2)
        when 'winter' then 1 when 'spring' then 2 when 'summer' then 3 else 4 end
  end;
$$;

revoke all on function public.term_rank(text) from public, anon, authenticated;

alter table public.school_term_settings
  add column next_term text
    check (next_term ~ '^[0-9]{4}-(spring|summer|fall|winter)$'),
  add constraint school_term_settings_next_after_current
    check (next_term is null or public.term_rank(next_term) > public.term_rank(current_term));

-- ---------------------------------------------------------------------------
-- 2. 加入、退出：开放学期都可以
-- ---------------------------------------------------------------------------
-- next_term 为空时 `c.term in (current, null)` 只在等于 current 时为真，与原规则一致。
alter policy course_members_insert_self on public.course_members
  with check (
    (select public.has_completed_onboarding())
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.courses c
      join public.school_term_settings terms on terms.school_id = c.school_id
      where c.id = course_id
        and c.school_id = (select public.current_school_id())
        and c.term in (terms.current_term, terms.next_term)
    )
  );

alter policy course_members_delete_self on public.course_members
  using (
    (select public.has_completed_onboarding())
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.courses c
      join public.school_term_settings terms on terms.school_id = c.school_id
      where c.id = course_id
        and c.school_id = (select public.current_school_id())
        and c.term in (terms.current_term, terms.next_term)
    )
  );

-- ---------------------------------------------------------------------------
-- 3. 归档：不在开放学期才归档
-- ---------------------------------------------------------------------------
create or replace function public.sync_school_course_archives()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations conversations
  set archived_at = case
    when courses.term = new.current_term
      or courses.term is not distinct from new.next_term then null
    else coalesce(conversations.archived_at, now())
  end
  from public.course_conversations course_links
  join public.courses courses on courses.id = course_links.course_id
  where conversations.id = course_links.conversation_id
    and courses.school_id = new.school_id;
  return new;
end;
$$;

revoke all on function public.sync_school_course_archives() from public, anon, authenticated;

drop trigger school_term_settings_sync_archives on public.school_term_settings;
create trigger school_term_settings_sync_archives
  after insert or update of current_term, next_term on public.school_term_settings
  for each row execute function public.sync_school_course_archives();

-- ---------------------------------------------------------------------------
-- 4. 大厅课程：增加 upcoming
-- ---------------------------------------------------------------------------
-- 返回列变了，只能删掉重建。新增列放在最后，旧前端按列名读取，不受影响。
drop function public.get_dashboard_courses(text);

create function public.get_dashboard_courses(target_school text)
returns table (
  course_id uuid,
  school_id text,
  code text,
  title text,
  term text,
  conversation_id uuid,
  archived boolean,
  member_count integer,
  upcoming boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    course.id,
    course.school_id,
    course.code,
    course.title,
    course.term,
    link.conversation_id,
    (
      not (course.term = settings.current_term or course.term is not distinct from settings.next_term)
      or conversation.id is null
      or conversation.archived_at is not null
    ),
    (
      select count(*)::integer
      from public.conversation_members conversation_member
      where conversation_member.conversation_id = link.conversation_id
    ),
    (
      course.term is not distinct from settings.next_term
      and conversation.id is not null
      and conversation.archived_at is null
    )
  from public.school_term_settings settings
  join public.course_members membership
    on membership.user_id = (select auth.uid())
  join public.courses course
    on course.id = membership.course_id
   and course.school_id = target_school
  join public.course_conversations link
    on link.course_id = course.id
  left join public.conversations conversation
    on conversation.id = link.conversation_id
  where settings.school_id = target_school;
$$;

revoke all on function public.get_dashboard_courses(text) from public, anon, authenticated;
grant execute on function public.get_dashboard_courses(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. 物化：每个开放学期各一行结果
-- ---------------------------------------------------------------------------
create or replace function public.materialize_catalog_courses(target_school text)
returns table (
  materialized_term text,
  created_count integer,
  existing_count integer,
  invalid_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  settings record;
  open_term text;
  total_rows integer;
  invalid_rows integer;
  inserted_rows integer;
begin
  select terms.current_term, terms.next_term into settings
  from public.school_term_settings terms
  where terms.school_id = target_school;

  -- 没设学期就不猜：宁可报错让运营补上，也不要把课建进一个错误的学期
  if settings.current_term is null then
    raise exception '学校 % 尚未设置当前学期（school_term_settings）', target_school;
  end if;

  select count(*) into total_rows
  from public.course_catalog catalog
  where catalog.school_id = target_school;

  -- courses 的约束比 course_catalog 严：课号 2–20 字、课名 1–120 字。不合规的行跳过并计数。
  select count(*) into invalid_rows
  from public.course_catalog catalog
  where catalog.school_id = target_school
    and not (
      char_length(trim(catalog.code)) between 2 and 20
      and char_length(trim(catalog.title)) between 1 and 120
    );

  foreach open_term in array array_remove(array[settings.current_term, settings.next_term], null) loop
    insert into public.courses (school_id, code, title, term)
    select catalog.school_id, catalog.code, catalog.title, open_term
    from public.course_catalog catalog
    where catalog.school_id = target_school
      and char_length(trim(catalog.code)) between 2 and 20
      and char_length(trim(catalog.title)) between 1 and 120
    on conflict (school_id, code_normalized, term) do nothing;

    get diagnostics inserted_rows = row_count;

    materialized_term := open_term;
    created_count := inserted_rows;
    existing_count := total_rows - invalid_rows - inserted_rows;
    invalid_count := invalid_rows;
    return next;
  end loop;
end;
$$;

revoke all on function public.materialize_catalog_courses(text) from public, anon, authenticated;
grant execute on function public.materialize_catalog_courses(text) to service_role;

create or replace function public.admin_materialize_catalog(target_school text)
returns table (
  materialized_term text,
  created_count integer,
  existing_count integer,
  invalid_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  caller uuid := public.require_platform_role('admin');
  outcome record;
  outcomes jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.schools schools where schools.id = target_school) then
    raise exception '找不到这所学校。' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.school_term_settings terms
    where terms.school_id = target_school
  ) then
    raise exception '这所学校还没有设置当前学期，请先设置。' using errcode = '22023';
  end if;

  for outcome in select * from public.materialize_catalog_courses(target_school) loop
    outcomes := outcomes || jsonb_build_array(to_jsonb(outcome));
    materialized_term := outcome.materialized_term;
    created_count := outcome.created_count;
    existing_count := outcome.existing_count;
    invalid_count := outcome.invalid_count;
    return next;
  end loop;

  perform public.write_admin_audit(
    caller, 'catalog.materialize', target_school, jsonb_build_object('terms', outcomes)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. 管理员：切换当前学期、设置下学期、学校列表、保存单门课
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_current_term(
  target_school text,
  new_term text
)
returns table (
  materialized_term text,
  created_count integer,
  existing_count integer,
  invalid_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  caller uuid := public.require_platform_role('admin');
  normalized text := lower(btrim(new_term));
  previous record;
begin
  if not exists (select 1 from public.schools schools where schools.id = target_school) then
    raise exception '找不到这所学校。' using errcode = '22023';
  end if;

  if normalized is null
    or normalized !~ '^[0-9]{4}-(spring|summer|fall|winter)$'
  then
    raise exception '学期格式应为「年份-季节」，例如 2027-spring。'
      using errcode = '22023';
  end if;

  select terms.current_term, terms.next_term into previous
  from public.school_term_settings terms
  where terms.school_id = target_school;

  if previous.current_term = normalized then
    raise exception '当前学期已经是 %。', normalized using errcode = '22023';
  end if;

  -- 下学期必须晚于当前学期：切到下学期（或更晚）时，原来的下学期自动清空。
  insert into public.school_term_settings (school_id, current_term, next_term, updated_at)
  values (target_school, normalized, null, now())
  on conflict (school_id) do update
    set current_term = excluded.current_term,
        next_term = case
          when public.school_term_settings.next_term is not null
            and public.term_rank(public.school_term_settings.next_term) > public.term_rank(excluded.current_term)
          then public.school_term_settings.next_term
          else null
        end,
        updated_at = excluded.updated_at;

  perform public.write_admin_audit(
    caller, 'term.switch', target_school,
    jsonb_build_object('from', previous.current_term, 'to', normalized, 'previous_next', previous.next_term)
  );

  return query
  select * from public.materialize_catalog_courses(target_school);
end;
$$;

create function public.admin_set_next_term(
  target_school text,
  new_term text
)
returns table (
  materialized_term text,
  created_count integer,
  existing_count integer,
  invalid_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  caller uuid := public.require_platform_role('admin');
  normalized text := nullif(lower(btrim(coalesce(new_term, ''))), '');
  previous record;
begin
  if not exists (select 1 from public.schools schools where schools.id = target_school) then
    raise exception '找不到这所学校。' using errcode = '22023';
  end if;

  select terms.current_term, terms.next_term into previous
  from public.school_term_settings terms
  where terms.school_id = target_school;

  if previous.current_term is null then
    raise exception '这所学校还没有设置当前学期，请先设置。' using errcode = '22023';
  end if;

  if normalized is not null then
    if normalized !~ '^[0-9]{4}-(spring|summer|fall|winter)$' then
      raise exception '学期格式应为「年份-季节」，例如 2027-spring。' using errcode = '22023';
    end if;
    if public.term_rank(normalized) <= public.term_rank(previous.current_term) then
      raise exception '下学期要晚于当前学期 %。', previous.current_term using errcode = '22023';
    end if;
  end if;

  if previous.next_term is not distinct from normalized then
    raise exception '下学期已经是 %。', coalesce(normalized, '未开放') using errcode = '22023';
  end if;

  update public.school_term_settings
  set next_term = normalized, updated_at = now()
  where school_id = target_school;

  perform public.write_admin_audit(
    caller, 'term.set_next', target_school,
    jsonb_build_object('from', previous.next_term, 'to', normalized)
  );

  return query
  select * from public.materialize_catalog_courses(target_school)
  where materialized_term is not distinct from normalized;
end;
$$;

drop function public.admin_list_schools();

create function public.admin_list_schools()
returns table (
  school_id text,
  name_zh text,
  name_en text,
  enabled boolean,
  current_term text,
  domains text[],
  catalog_count integer,
  current_course_count integer,
  member_count integer,
  next_term text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform public.require_platform_role('admin');

  return query
  select
    schools.id,
    schools.name_zh,
    schools.name_en,
    schools.enabled,
    terms.current_term,
    coalesce(
      (
        select array_agg(domains.domain order by char_length(domains.domain), domains.domain)
        from public.school_email_domains domains
        where domains.school_id = schools.id
      ),
      '{}'::text[]
    ),
    (
      select count(*)::integer
      from public.course_catalog catalog
      where catalog.school_id = schools.id
    ),
    (
      select count(*)::integer
      from public.courses courses
      where courses.school_id = schools.id
        and courses.term = terms.current_term
    ),
    (
      select count(*)::integer
      from public.member_accounts members
      where members.school_id = schools.id
    ),
    terms.next_term
  from public.schools schools
  left join public.school_term_settings terms on terms.school_id = schools.id
  order by schools.enabled desc, schools.name_en;
end;
$$;

create or replace function public.admin_save_catalog_course(
  target_school text,
  course_code text,
  course_title text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := public.require_platform_role('admin');
  code_text text := upper(regexp_replace(btrim(course_code), '\s+', ' ', 'g'));
  title_text text := regexp_replace(btrim(course_title), '\s+', ' ', 'g');
  parts text[];
  normalized text;
  open_terms text[];
  open_term text;
  outcome text;
begin
  if not exists (select 1 from public.schools schools where schools.id = target_school) then
    raise exception '找不到这所学校。' using errcode = '22023';
  end if;

  -- 学科可以含空格（'ACCT I S'），所以从末尾切编号：学科必须以非数字结尾
  parts := regexp_match(
    code_text,
    '^(.*[^0-9[:space:]])[[:space:]]*([0-9]{1,4}[A-Z]?)$'
  );

  if parts is null
    or char_length(code_text) not between 2 and 40
    or char_length(btrim(parts[1])) > 20
  then
    raise exception '课号格式应为「学科 + 编号」，例如 EECS 280。'
      using errcode = '22023';
  end if;

  if coalesce(char_length(title_text), 0) not between 1 and 200 then
    raise exception '课名需要 1–200 个字符。' using errcode = '22023';
  end if;

  normalized := regexp_replace(code_text, '[^A-Z0-9]', '', 'g');

  insert into public.course_catalog (school_id, code, subject, number, title, updated_at)
  values (target_school, code_text, btrim(parts[1]), parts[2], title_text, now())
  on conflict (school_id, code_normalized) do update
    set code = excluded.code,
        subject = excluded.subject,
        number = excluded.number,
        title = excluded.title,
        updated_at = excluded.updated_at;

  select array_remove(array[terms.current_term, terms.next_term], null) into open_terms
  from public.school_term_settings terms
  where terms.school_id = target_school;

  -- 课程表的约束比目录严（课号 2–20 字、课名 1–120 字）
  if coalesce(cardinality(open_terms), 0) = 0
    or char_length(code_text) > 20
    or char_length(title_text) > 120
  then
    outcome := 'catalog_only';
  else
    outcome := 'updated';
    foreach open_term in array open_terms loop
      update public.courses courses
      set code = code_text,
          title = title_text
      where courses.school_id = target_school
        and courses.term = open_term
        and courses.code_normalized = normalized;

      if not found then
        insert into public.courses (school_id, code, title, term)
        values (target_school, code_text, title_text, open_term);
        outcome := 'created';
      end if;
    end loop;
  end if;

  perform public.write_admin_audit(
    caller, 'catalog.save_course', target_school,
    jsonb_build_object('code', code_text, 'title', title_text, 'outcome', outcome, 'terms', to_jsonb(open_terms))
  );
  return outcome;
end;
$$;

-- 按 202609100005 的规矩写全：收回 public、anon、authenticated，再只授予 authenticated。
revoke all on function
  public.admin_list_schools(),
  public.admin_set_current_term(text, text),
  public.admin_set_next_term(text, text),
  public.admin_materialize_catalog(text),
  public.admin_save_catalog_course(text, text, text)
from public, anon, authenticated;

grant execute on function
  public.admin_list_schools(),
  public.admin_set_current_term(text, text),
  public.admin_set_next_term(text, text),
  public.admin_materialize_catalog(text),
  public.admin_save_catalog_course(text, text, text)
to authenticated;

commit;
