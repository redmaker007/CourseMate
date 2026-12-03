-- 私聊成员可以读取自己那一行 conversation_members（已读位置、清除位置）。
--
-- 202609100001 只给 conversation_members 建了课程群的读取策略。网页私聊通过 security definer
-- 函数取状态，不直接读这张表；而手机接口（src/features/messages/mobile-message-data.ts）
-- 以成员身份直接读自己的已读 / 清除位置，私聊里读不到，导致 App 打开任何私聊都返回 404
-- （2026-12-02 TestFlight 内测发现）。
--
-- 边界：只放行本人那一行，且仍要求能访问该私聊（已完成引导、未停用、是会话成员）；
-- 读不到对方的已读位置，也读不到别人的私聊。写入仍只能走既有 RPC。重复执行无副作用。

begin;

drop policy if exists conversation_members_select_own_direct on public.conversation_members;
create policy conversation_members_select_own_direct
  on public.conversation_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and public.can_access_direct_conversation(conversation_id)
  );

commit;
