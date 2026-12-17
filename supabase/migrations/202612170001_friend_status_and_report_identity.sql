-- 好友页与会话详情共用发送资格判断，保留拉黑方向和跨校历史。
-- 举报使用规范 UUID 写入目标与留存关系，不覆盖旧记录。
begin;

create or replace function public.list_friends(include_hidden boolean default false)
returns table (
  member_id uuid,
  display_name text,
  effective_name text,
  avatar_url text,
  major text,
  grad_year integer,
  shared_courses jsonb,
  hidden boolean,
  send_status text,
  block_status text,
  conversation_id uuid
)
language sql
security definer
stable
set search_path = ''
as $$
  with mine as (
    select
      friendship.pair_low,
      friendship.pair_high,
      case
        when friendship.pair_low = auth.uid() then friendship.pair_high
        else friendship.pair_low
      end as other_id
    from public.friendships friendship
    where friendship.active
      and auth.uid() in (friendship.pair_low, friendship.pair_high)
      and public.has_completed_onboarding()
  )
  select
    mine.other_id,
    profile.display_name,
    coalesce(preference.note, profile.display_name),
    profile.avatar_url,
    profile.major,
    profile.grad_year,
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', course.id,
          'code', course.code,
          'title', course.title
        ) order by course.code, course.id
      )
      from public.course_members my_membership
      join public.course_members their_membership
        on their_membership.course_id = my_membership.course_id
       and their_membership.user_id = mine.other_id
      join public.courses course on course.id = my_membership.course_id
      join public.school_term_settings term
        on term.school_id = course.school_id
       and term.current_term = course.term
      where my_membership.user_id = auth.uid()
        and course.school_id = public.current_school_id()
    ), '[]'::jsonb),
    coalesce(preference.hidden, false),
    case
      when block_status.value <> 'none' then 'blocked'
      when public.can_send_to_direct_conversation(direct.conversation_id) then 'allowed'
      else 'readonly'
    end,
    block_status.value,
    direct.conversation_id
  from mine
  join public.profiles profile on profile.id = mine.other_id
  cross join lateral (
    select public.member_block_status(mine.other_id) as value
  ) block_status
  left join public.friend_preferences preference
    on preference.pair_low = mine.pair_low
   and preference.pair_high = mine.pair_high
   and preference.owner_id = auth.uid()
  left join public.direct_conversations direct
    on direct.member_low = mine.pair_low
   and direct.member_high = mine.pair_high
  where include_hidden or not coalesce(preference.hidden, false)
  order by coalesce(preference.note, profile.display_name), mine.other_id;
$$;

create or replace function public.create_behavior_report(
  target_type text,
  target_id text,
  report_reason text,
  report_details text default null
)
returns table (result_status text, report_id uuid)
language plpgsql
security definer
volatile
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  normalized_details text := nullif(trim(report_details), '');
  normalized_target text := trim(target_id);
  subject_id uuid;
  evidence_snapshot jsonb;
  created_report_id uuid;
  existing_report_id uuid;
  target_uuid uuid;
  target_message_id bigint;
begin
  -- 注销和举报共用短事务锁，避免注销后又写回旧证据快照。
  perform pg_advisory_xact_lock(hashtextextended('coursemate:report-account-lifecycle', 0));
  if not public.has_completed_onboarding() then
    return query select 'onboarding_required'::text, null::uuid;
    return;
  end if;

  if report_reason not in ('harassment', 'spam', 'impersonation', 'threat', 'inappropriate', 'other') then
    return query select 'invalid_reason'::text, null::uuid;
    return;
  end if;
  if char_length(normalized_details) > 1000
     or (report_reason = 'other' and normalized_details is null) then
    return query select 'invalid_details'::text, null::uuid;
    return;
  end if;

  if target_type in ('friend_request', 'profile') then
    if normalized_target !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
      return query select 'invalid_target'::text, null::uuid;
      return;
    end if;
    target_uuid := normalized_target::uuid;
    normalized_target := target_uuid::text;
  elsif target_type = 'message' then
    if normalized_target !~ '^[1-9][0-9]*$' then
      return query select 'invalid_target'::text, null::uuid;
      return;
    end if;
    begin
      target_message_id := normalized_target::bigint;
    exception when numeric_value_out_of_range then
      return query select 'invalid_target'::text, null::uuid;
      return;
    end;
  else
    return query select 'invalid_target'::text, null::uuid;
    return;
  end if;

  if target_type = 'friend_request' then
    if exists (
      select 1 from public.friend_requests request
      where request.id = target_uuid and request.requester_id = actor
    ) then
      return query select 'self_report'::text, null::uuid;
      return;
    end if;
    select request.requester_id,
      jsonb_build_object(
        'target_type', 'friend_request', 'request_id', request.id,
        'message', request.message, 'status', request.status,
        'created_at', request.created_at, 'expires_at', request.expires_at
      )
    into subject_id, evidence_snapshot
    from public.friend_requests request
    where request.id = target_uuid and request.recipient_id = actor;
  elsif target_type = 'message' then
    if exists (
      select 1 from public.messages message
      where message.id = target_message_id and message.sender_id = actor
    ) then
      return query select 'self_report'::text, null::uuid;
      return;
    end if;
    select message.sender_id,
      jsonb_build_object(
        'target_type', 'message', 'message_id', message.id,
        'conversation_id', message.conversation_id, 'body', message.body,
        'created_at', message.created_at,
        'conversation_kind', conversation.kind,
        'course_id', course_link.course_id
      ) - case when course_link.course_id is null then 'course_id' else '' end
    into subject_id, evidence_snapshot
    from public.messages message
    join public.conversations conversation on conversation.id = message.conversation_id
    left join public.course_conversations course_link
      on course_link.conversation_id = message.conversation_id
    where message.id = target_message_id
      and message.sender_id is not null
      and message.deleted_at is null
      and (
        -- 私聊：沿用原条件，参与者且未被本人清除。
        (
          conversation.kind = 'direct'
          and public.can_access_direct_conversation(message.conversation_id)
          and exists (
            select 1 from public.conversation_members membership
            where membership.conversation_id = message.conversation_id
              and membership.user_id = actor
              and (
                membership.cleared_through_message_id is null
                or message.id > membership.cleared_through_message_id
              )
          )
        )
        -- 课程群：与 messages_select_course_member 相同的可读条件——
        -- 当前学校、已完成 onboarding、调用者仍是该课程会话成员。退出课程后不能再举报。
        or (
          conversation.kind = 'course'
          and public.can_access_course_conversation(message.conversation_id)
        )
      );
  else
    if target_uuid = actor then
      return query select 'self_report'::text, null::uuid;
      return;
    end if;
    select profile.id,
      jsonb_build_object(
        'target_type', 'profile', 'profile_id', profile.id,
        'display_name', profile.display_name, 'avatar_url', profile.avatar_url,
        'major', profile.major, 'grad_year', profile.grad_year
      )
    into subject_id, evidence_snapshot
    from public.profiles profile
    where profile.id = target_uuid
      and (
        exists (
          select 1 from public.member_accounts target_account
          where target_account.user_id = profile.id
            and public.effective_member_school_id(target_account.user_id) = public.current_school_id()
        )
        or public.shares_course_with(profile.id)
        or exists (
          select 1 from public.friendships friendship
          where friendship.pair_low = least(actor, profile.id)
            and friendship.pair_high = greatest(actor, profile.id)
            and friendship.active
        )
        or exists (
          select 1 from public.friend_requests request
          where actor in (request.requester_id, request.recipient_id)
            and profile.id in (request.requester_id, request.recipient_id)
        )
      );
  end if;

  if subject_id is null or evidence_snapshot is null then
    return query select 'not_available'::text, null::uuid;
    return;
  end if;
  if subject_id = actor then
    return query select 'self_report'::text, null::uuid;
    return;
  end if;

  -- 历史数据可能已有大写或混合大小写的待办。先完成可见性检查，
  -- 在同一把举报事务锁内复用最早的记录，不调整原始证据或代替审核员结案。
  if target_uuid is not null then
    select report.id into existing_report_id
    from public.behavior_reports report
    where report.reporter_id = actor
      and report.target_type = create_behavior_report.target_type
      and lower(report.target_id) = normalized_target
      and report.status = 'pending'
    order by report.created_at, report.id
    limit 1;
    if found then
      return query select 'already_pending'::text, existing_report_id;
      return;
    end if;
  end if;

  insert into public.behavior_reports
    (reporter_id, target_type, target_id, reason, details)
  values (actor, target_type, normalized_target, report_reason, normalized_details)
  on conflict do nothing
  returning id into created_report_id;

  if created_report_id is null then
    select report.id into existing_report_id
    from public.behavior_reports report
    where report.reporter_id = actor
      and report.target_type = create_behavior_report.target_type
      and report.target_id = normalized_target
      and report.status = 'pending';
    return query select 'already_pending'::text, existing_report_id;
    return;
  end if;

  insert into public.report_evidence
    (report_id, reported_user_id, snapshot)
  values (created_report_id, subject_id, evidence_snapshot);
  insert into public.report_source_retention
    (report_id, source_type, source_id)
  values (created_report_id, target_type, normalized_target);

  return query select 'created'::text, created_report_id;
end;
$$;

revoke all on function public.list_friends(boolean),
  public.create_behavior_report(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.list_friends(boolean),
  public.create_behavior_report(text, text, text, text)
  to authenticated;

commit;
