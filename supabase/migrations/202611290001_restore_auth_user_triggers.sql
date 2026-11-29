-- 恢复 auth.users 上的两个触发器，并补登记期间新注册的成员账号。
--
-- 原因：2026-09-25 搬到 CourseMate-east 时只导出了 public schema，
-- 202609050002 建在 auth.users 上的两个触发器没有随之迁移（函数在 public，
-- 迁移历史也已登记为已应用）。结果：
--   1. bind_member_account_after_email_confirmation 缺失 → 新用户验证码通过后
--      member_accounts 没有记录，record_email_verification 报 member_required，
--      应用随即登出并提示"暂时不可用"；09-25 之后没有任何新成员能注册成功。
--   2. reject_course_mate_auth_email_change 缺失 → 已登录成员可以经 Auth 改登录邮箱。
--
-- 本迁移可重复执行：先删再建，补登记只插入缺失的行。
-- 函数本身未丢失，这里不重新定义，只重建触发器。

begin;

drop trigger if exists bind_member_account_after_email_confirmation on auth.users;
create trigger bind_member_account_after_email_confirmation
after insert or update of email_confirmed_at on auth.users
for each row
when (new.email_confirmed_at is not null)
execute function public.bind_verified_email_to_member_account();

drop trigger if exists reject_course_mate_auth_email_change on auth.users;
create trigger reject_course_mate_auth_email_change
before update of email on auth.users
for each row
execute function public.reject_auth_email_change();

-- 补登记：已确认邮箱、却没有成员账号的用户，按邮箱域名绑定到当前开放的学校。
-- 域名已不属于任何开放学校的跳过（与触发器同样的判断，不放宽准入）。
insert into public.member_accounts (user_id, school_id)
select users.id, school.id
from auth.users as users
cross join lateral (
  select public.enabled_school_id_for_email_domain(
    lower(split_part(btrim(users.email), '@', 2))
  ) as id
) as school
where users.email_confirmed_at is not null
  and length(btrim(users.email)) - length(replace(btrim(users.email), '@', '')) = 1
  and school.id is not null
  and not exists (
    select 1 from public.member_accounts where member_accounts.user_id = users.id
  )
on conflict (user_id) do nothing;

commit;
