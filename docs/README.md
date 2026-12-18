# 任务与代码索引

先定位任务，再读对应文档和文件。已在本次上下文中读过且未变化的内容无需重复读取。

## 最小阅读路径

- 只需了解项目：根目录 [CONTEXT.md](../CONTEXT.md) 与 [STATUS.md](STATUS.md)。
- 修改或排障：下面对应的一行 → 相关 ADR → 代码入口及相邻测试；追查原因时再打开 handoff。
- 运维操作：直接打开根目录 [README 的操作手册索引](../README.md#操作手册)中对应的一份；涉及多个步骤时再沿链接扩展。
- 原生 App 后端 PR 接手：读 [PR 交接](handoffs/mobile-backend-pr-handoff-20261027.md) 与 [严格审查记录](handoffs/mobile-strict-review-20261027.md)，再按模块打开逐票接口文档。
- 接手 Issue：先读该 Issue 的最新正文与评论，再使用本表定位；不批量加载所有历史工单。

## 按任务定位

以下源码路径相对于仓库根目录；先搜函数名或读目标段落，再按依赖扩大范围。

| 任务 | 首读文档 / 决策 | 代码入口 |
|---|---|---|
| OTP、登录、退出、学校准入 | [认证规格](specs/auth-email-otp.md)、[ADR-0001](adr/0001-separate-member-account-from-profile.md)；成员会话本地验签与令牌有效期见 [ADR-0009](adr/0009-verify-access-token-locally.md)；实测验收看 Issue #7 | `src/features/auth/`；`src/lib/supabase/`；`src/proxy.ts` |
| 密码登录、设置密码、30 天重新验证邮箱 | [ADR-0011](adr/0011-password-sign-in-with-monthly-email-reverification.md)；移动端接口见[移动认证交接](handoffs/mobile-auth-api.md)末节 | `src/features/auth/password-*.ts`；`supabase-password-adapters.ts`；`supabase/migrations/202610270001_password_sign_in.sql` |
| iPhone 客户端、本地检查、签名与内测 | [Expo 客户端说明](../apps/ios/README.md) | `apps/ios/`；`apps/ios/app.config.ts`；`apps/ios/eas.json` |
| 原生 App 登录、成员与资料 HTTP 接入 | [移动认证交接](handoffs/mobile-auth-api.md)；沿用上述认证 ADR | `src/app/api/mobile/v1/`；`src/features/auth/mobile-api.ts`；`src/features/auth/production-mobile-api.ts` |
| 原生 App 搜课、课程列表／详情、加退课与会话入口 | [移动课程交接](handoffs/mobile-courses-api.md)；沿用 ADR-0004／0007 | `src/features/courses/mobile-api.ts`；`supabase-course-search.ts`；`supabase-course-operations.ts` |
| 原生 App 好友、申请、屏蔽与拉黑 | [移动好友交接](handoffs/mobile-friends-api.md)；沿用 ADR-0006／0008 | `src/features/friends/mobile-api.ts`；`friendship-service.ts`；`supabase-friend-backend.ts` |
| 原生 App 课程／私聊消息、幂等、清除与缓存恢复 | [移动聊天交接](handoffs/mobile-messages-api.md)；沿用 ADR-0006／0008 | `src/features/messages/mobile-api.ts`；`mobile-message-data.ts`；既有发送／私聊 service 与 RPC |
| 原生 App 举报、受控证据与安全／发布缺口 | [移动举报交接](handoffs/mobile-reporting-api.md)；沿用既有举报／清理规则 | `src/features/reporting/mobile-api.ts`；`reporting-service.ts`；`supabase-reporting-backend.ts` |
| 原生 App 永久注销、本人核验、回执与删除同步 | [注销交接](handoffs/mobile-account-deletion-api.md)、[数据清单](handoffs/account-deletion-design.md)；涉及举报／清理及会话 ADR | `src/features/auth/account-deletion-api.ts`；`account-deletion-context.ts`；注销迁移及集成测试 |
| 隐私政策／用户协议／帮助页、App 隐私标签、举报处理 | [待决定事项与答复](policies/privacy-and-safety-open-questions.md)、[政策事实来源与隐私标签草稿](policies/privacy-policy-sources.md)、[举报处理手册](runbooks/report-handling.md)、[审核账号手册](runbooks/app-review-account.md) | `src/app/privacy/`、`src/app/terms/`、`src/app/support/`；`src/features/legal/`；`src/proxy.ts`（matcher 排除这三个路径） |
| 设置页、网页永久注销 | [注销交接](handoffs/mobile-account-deletion-api.md)（网页复用同一流程） | `src/app/(member)/settings/`；`src/features/auth/web-account-deletion*.ts`；`account-deletion-card.tsx` |
| 内容过滤（发送时拦截、数据库词表） | [词表维护手册](runbooks/content-filter.md) | `supabase/migrations/202611220002_content_filter.sql`；`src/features/moderation/content-filter.ts` |
| iOS 私信推送、设备绑定／解绑和恢复调度 | [原生推送交接](handoffs/mobile-push-api.md)；沿用认证／消息与注销边界 | `src/features/push/mobile-api.ts`；`apns.ts`；`mobile-dispatch.ts`；`202610260002_mobile_push.sql` |
| 资料保存、首次登录卡住 | [ADR-0004](adr/0004-require-profile-onboarding-for-app-access.md)；权限事故见[课程整合交接](handoffs/course-catalog-integration.md)“新成员卡在 onboarding” | `src/features/profile/`；`src/app/onboarding/profile/` |
| 搜课、加退课、课程消息 | [ADR-0007](adr/0007-lazy-course-conversation-creation.md)、下学期开放见 [ADR-0014](adr/0014-next-term-enrollment.md)、[统一会话交接](handoffs/unified-conversation-core.md)；课程来源见[录入课程](runbooks/seed-courses.md) | `src/features/courses/`；`src/app/(member)/dashboard/`；`src/app/(member)/courses/`；`src/app/api/courses/` |
| 好友、拉黑、私聊与可靠发送 | [好友页面](handoffs/friend-pages.md)、[第一阶段联调](handoffs/phase-one-integration.md)、[可靠发送验收](testing/issue-23-message-send.md) | `src/features/friends/`；`src/features/messages/`；`src/app/(member)/(inbox)/`（「消息与好友」两栏：左栏列表在 `layout.tsx`，右栏页面在 `src/features/friends/friends-page.tsx`） |
| 举报、证据与私聊清理 | [举报交接](handoffs/behavior-reporting.md)、[清理交接](handoffs/direct-message-cleanup.md) | `src/features/reporting/`；课程消息举报 `202611220001_course_message_reporting.sql`；证据到期清理 `202611220003_report_evidence_retention.sql`；`scripts/direct-message-cleanup.mjs`；`supabase/migrations/` |
| 管理身份、学校、学期、录课 | [ADR-0005](adr/0005-platform-roles-and-admin-functions.md)、[管理手册](runbooks/platform-admin.md) | `src/features/admin/`；`src/app/admin/`；`supabase/migrations/202609100006_platform_admin.sql` |
| 管理员跨校测试、当前学校判断 | [ADR-0006](adr/0006-admin-cross-school-testing.md)、[管理手册](runbooks/platform-admin.md)「切换测试学校」 | `supabase/migrations/202609120002_admin_school_testing.sql`；`src/features/admin/school-test-actions.ts`；`src/features/auth/session.ts` |
| xlsx 解析或导入脚本 | [录入课程](runbooks/seed-courses.md)；课程数据来源规则读 [ADR-0012](adr/0012-course-catalog-from-public-pages.md)（取代 ADR-0002） | `scripts/course-catalog-parse.mts`；`scripts/import-course-catalog.mts`；`src/features/admin/components/catalog-import.tsx` |
| 大厅与页面布局 | [协作约定](../CONTRIBUTING.md)、[路由交接](handoffs/frontend-routing-and-dashboard.md) | `src/app/**/page.tsx`；`src/features/*/components/`；导航外壳：`src/app/(member)/layout.tsx`、`src/features/shell/`；设计变量：`src/app/globals.css` |
| iOS App 界面设计稿 | [iOS 界面设计稿](design/ios/README.md)（Discord 式布局，深色） | `docs/design/ios/`（设计源文件，非 App 代码） |
| 外观与深色模式 | 设计变量与深浅色两套取值在 `globals.css` 顶部注释；主题存 cookie、服务端直接输出 | `src/features/theme/`；`src/app/layout.tsx`（读 cookie）；`src/app/globals.css`；切换入口在导航栏底部和「我的」页 |
| 延迟显示（网络 / 服务毫秒读数） | [STATUS](STATUS.md)「延迟显示」一行；两个读数各测什么见 `measure-latency.ts` 里的注释 | `src/features/latency/`；`src/app/api/ping/route.ts`；`src/app/layout.tsx`（挂载）；`src/app/(member)/profile/page.tsx`（开关） |
| 网页推送（私聊、好友申请通知） | [ADR-0010](adr/0010-web-push-via-restricted-rpc.md)、[推送运维手册](runbooks/web-push.md)；放弃 PWA 后只对电脑浏览器有用，见 [ADR-0013](adr/0013-drop-pwa-mobile-channel.md) | `src/features/push/`；`public/sw.js`；`supabase/migrations/202610040001_web_push.sql` |
| schema、RLS、函数权限 | [数据库说明](../supabase/README.md)、[新建项目手册](runbooks/new-supabase-project.md)及相关业务 ADR | `supabase/migrations/`；集成验证见 `phase-one-integration.test.ts`、`platform-admin.test.ts` 与 `admin-school-testing.test.ts`（自动加载全部 SQL 迁移） |
| 环境、部署、收不到验证码 | 对应[操作手册](../README.md#操作手册)；需要当时证据再看[环境交接](handoffs/environment-and-deployment.md) | `.env.example`；`supabase/config.toml`；`supabase/templates/email-otp.html` |
| 换 Supabase 项目或区域、搬迁数据、页面变慢 | [迁移手册](runbooks/migrate-supabase-project.md)；当前生产项目见 [STATUS](STATUS.md)，当时的操作、证据与待办见[发布交接](handoffs/release-20260925.md) | `vercel.json`（函数区域）；`supabase/migrations/`（迁移历史登记） |

## 架构边界与已知陷阱

- 页面负责路由和取数；feature 的 service / adapter / actions / queries 负责业务与数据。认证 service 返回结果，页面或功能包装层决定跳转。
- `member_accounts` 保存身份与学校归属，`profiles` 保存公开资料；进入主应用必须完成 onboarding。邮箱不作为公开成员资料。
- `course_catalog` 是无学期目录，`courses` 是带学期课程；`school_term_settings` 是当前学期唯一来源。加退课同步会话成员，学期切换归档旧课程会话。
- 资料保存保留“先 insert，唯一键冲突再 update”；好友模块的列权限会让 upsert 失败。变更权限时检查所有相关读写与完整迁移链路。
- 管理写入经固定 RPC，数据库函数校验身份并记审计；内部函数不向客户端授权。不要靠隐藏按钮代替授权。
- xlsx 解析器由浏览器和 CLI 共用，不能引入 Node 专属依赖；浏览器每 200 门分批写入。
- SQL Editor 执行曾发生非原子迁移事故。手工执行有报错就停下核实；直连或 CLI 迁移前先按手册核对迁移记录。
- 历史文档曾写“学生手动建课”“Profile 可缺失”“尚无业务页面”；当前分别按课程流程、ADR-0004 和实际路由判断。发现其他冲突需说明，不能静默覆盖 ADR。

## 文档职责

| 内容 | 唯一维护位置 |
|---|---|
| 业务术语 / 架构决策 | `CONTEXT.md` / `docs/adr/` |
| 当前进度、待办和验证状态 | `docs/STATUS.md`，注明日期与证据 |
| 具体操作步骤 | `docs/runbooks/` |
| 当时的实现、事故经过和验证证据 | `docs/handoffs/`，保留历史，不作为实时状态 |
| 文件定位 / 协作流程 | 本索引 / `CONTRIBUTING.md` |

新增模块时补本表对应的一行；不要为每个任务复制整份项目介绍。变更文档后检查相对链接与路径；代码验证顺序以[本地开发手册](runbooks/local-development.md)为准。
