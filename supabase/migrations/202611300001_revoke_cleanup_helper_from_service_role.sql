-- 收回生产库搬迁（2026-09-25）时多出来的一项函数执行权限。
--
-- 202609110005 规定 eligible_direct_message_cleanup 不对任何 API 角色开放，
-- 只由 preview_direct_message_cleanup / run_direct_message_cleanup（security definer，
-- 以函数所有者身份执行）在内部调用。2026-11-30 的结构比对发现生产库里 service_role
-- 仍能直接执行它，应是搬迁恢复权限时多授予的。service_role 本身拥有全库权限，
-- 这不构成越权；收回只是让生产库与迁移链完全一致。重复执行无副作用。

revoke execute on function public.eligible_direct_message_cleanup(timestamptz)
from public, anon, authenticated, service_role;
