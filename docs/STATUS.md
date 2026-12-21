# 当前状态

## 2026-12-21：交接（用户离美约三周，远程跟进）

截至 12-21 生产状态：网站为 `main` `7a2dc11`（#88），迁移最新 `202612060001`，App 最新为 TestFlight build 8（课程搜索联想）。三所学校当前学期都是 `2026-fall`，**都没有开放下学期**。

**待办，按优先级**：

1. **#96（Danny，聊天同步 / 好友只读 / 举报去重，仍是草稿）**：12-17 审过无阻塞问题（网页 1019 项、App 47 项测试与 build / lint / typecheck 通过；迁移 `202612170001` 只改 `list_friends`、`create_behavior_report` 两个函数，与旧定义逐段比对没有丢掉权限检查；build 8 不读新增的 `readonly`）。上线步骤：Danny 转为 ready → 解决 `docs/STATUS.md` 冲突 → 用户本人备份 → dry run 确认只推这一条 → 应用迁移 → 合并 → 按[部署手册](runbooks/deploy.md)发布网站。迁移日期晚于 #88，顺序没有问题。
2. **开放下学期**：何时、给哪所学校开放尚未决定。做法：`/admin` → 学校 → 「开放下学期」填 `2027-spring`，会同时物化该学期课程；用户随即能在搜课区看到「下学期」并加入。关闭时清空即可，下学期课程群会归档。**App 还没有选学期的界面**（接口已支持 `term`），只能在网页选。
3. **未做的走查**：build 8 真机搜索、网页搜索联想、开放下学期后的加课流程，都还没有在生产实际点过。
4. **Danny 提的漏搜反馈**：根因未确认，需要他补充反馈人的学校和时间（umich 计算机是 EECS，不是 COMP SCI）。

**远程工作要点**：

- 生产网站发布、数据库迁移见[部署手册](runbooks/deploy.md)；`supabase db push` 要带 `--remote`（CLI 3.x 不带默认连本地库），先 `--dry-run`。
- 生产备份由用户本人在自己的终端执行（Claude 会话被禁止导出生产数据），`supabase db dump` 需要先开 Docker Desktop：
  `npx supabase db dump --remote -f ..\coursemate-prod-schema-日期.sql`，数据加 `--data-only --use-copy`。12-21 备份在仓库外 `D:\Projects\self_Project\coursemate-prod-*-20261220.sql`（含用户数据，确认无误后自行处理）。
- iOS：在 `apps/ios` 执行 `npx eas-cli build --platform ios --profile production --non-interactive --no-wait`，完成后 `npx eas-cli submit --platform ios --id <构建 id> --non-interactive`；需要 Expo 与 Apple 账号登录。
- **不依赖原电脑**：12-21 核对，代码、文档、分支都在 GitHub；原电脑上没有未推送的提交或未提交的改动。`.vercel/`、`supabase/.temp/` 可以重新生成。唯一的旧 stash（`feature/web-push`，未审查）已存为远程分支 `archive/web-push-stash`。
- **换电脑工作**：
  1. `git clone` → `npm ci` → `npx vercel login` → `npx vercel link`（项目 `course-mate`）→ `npx supabase login` → `npx supabase link --project-ref xpmkpkplftgtfzecdwpd`。
  2. 自己新建 `.env.local`，只需 `.env.example` 里的前四项：`NEXT_PUBLIC_SUPABASE_URL` 和 `NEXT_PUBLIC_SUPABASE_ANON_KEY` 从 Supabase 后台 API 设置复制（都是公开值）；`EMAIL_OTP_CONTEXT_SECRET` 本地填任意 32 位以上随机串；`NEXT_PUBLIC_SITE_URL=http://localhost:3000`。注意本地连的是生产库。
  3. 发布网站、推迁移只需要以上登录，不需要原电脑；生产的环境变量都在 Vercel 上。
- 远程分支 `feature/course-page-classmates` 可删。

## 2026-12-06：加课可选「当前学期 + 下学期」（12-21 已上线，下学期尚未开放）

队友提出想在搜课、加课时选下学期（例如 SP28、FALL 27），选课时提前进群。用户选方案 B，见 [ADR-0014](adr/0014-next-term-enrollment.md)。分支 `feature/next-term-enrollment`。

- **数据库**：迁移 `202612060001_next_term_enrollment.sql`。`school_term_settings.next_term` 可空、必须晚于当前学期；加入和退出 RLS 改为开放学期都可以；只有不在开放学期的课程群才归档；`get_dashboard_courses` 新增 `upcoming`；物化和保存单门课覆盖两个学期；新增 `admin_set_next_term`；切换当前学期时，下学期不晚于新当前学期就自动清空。
- **网页**：搜课区开放下学期后多出「本学期 / 下学期」选择；大厅多一个「下学期课程」分组；管理后台每校多一个「开放下学期」表单。
- **移动接口**：搜索可选 `term`，响应新增 `nextTerm`、`upcoming`，都是新增字段，已写进[移动课程交接](handoffs/mobile-courses-api.md)末节。**需要通知丹尼**。
- **未改**：好友页和按邮箱找人的「共同课程」仍只算当前学期；按日期自动切学期、每学期自动拉课表另行决定。
- **验证**：新增 `next-term-enrollment.test.ts`（完整迁移链，真实角色：开放、加入、退出、关闭归档、重新开放、切换学期、保存单门课、权限）；服务、移动接口、大厅页测试已补。本次 `npm test` 132 文件／960 项 → build → lint → typecheck 通过，test 和 lint 排除了 `.claude/worktrees/`。`database.ts` 是手工补的新列和函数，应用迁移后要从生产重新生成。**没有做浏览器实测**：本地 `.env.local` 连生产库，生产库还没有这条迁移。
- **12-17 合并 main**：搜索联想（#94）、课程详情页与课友名单都改为按开放学期判断。联想接口（网页 `/api/courses/suggestions`、手机 `courses/suggestions`）新增可选 `term`，不在开放学期返回 400，响应多 `nextTerm` 与实际搜索的 `term`；网页选了下学期时联想和提交都带上该学期。课程详情（含 `scope=current`）对下学期课程视为可加入，响应多 `nextTerm` 与 `upcoming`。
- **上线顺序**：先应用迁移，再发布前端。新前端会读 `next_term` 和 `upcoming`，所以不能先发前端；迁移先上线时旧前端照常可用。
- **12-21 上线**：用户本人先备份生产（结构 276 KB、数据 11.1 MB）。dry run 确认只推这一条后，`supabase db push --remote --yes` 应用到 `CourseMate-east`。只读核对：新函数 anon 都不能执行，管理函数仅 authenticated（函数内校验管理员），`term_rank`、`materialize_catalog_courses`、`sync_school_course_archives` 不对外开放；三校 `next_term` 均为空，行为与之前一致。随后合并 #88 为 `7a2dc11`，从干净 main 用 CLI 发布生产（cle1；未登录访问跳登录，手机联想接口未登录 401）。从生产重新生成类型并比对，`next_term`、`upcoming`、新管理函数与手写的 `database.ts` 一致，其余差异只是 CLI 3.x 的输出格式，未替换文件。**未在生产开放下学期，也未走查。**

## 2026-12-17：课程搜索联想与课号纠错（#94 已合并上线网站，TestFlight build 8 已提交）

- **功能（Danny，#93）**：网页和 App 同一个输入框补全学科与课号（如 `CO` → COMP SCI → 537），课号打错一位给相邻建议（`cs547` → 537），学科拼错一个字母也会纠正。点选后先进课程详情页，不会自动加课。新增网页 `GET /api/courses/suggestions` 与手机 `GET /courses/suggestions`，详情接口可带 `scope=current`；无迁移，旧版 App 不受影响。
- **#94 在 #93 基础上补充**（Danny 的两个提交原样保留）：
  - 课号前缀查询加索引范围条件。生产实测 UMich 搜「S」的单轮查询约 80ms → 约 5ms（原先带排序时会从本校第一门课一路扫过 1.8 万行），学科联想一次输入最多 8 轮。生产全部 34,509 个规范化课号只含 0-9、A-Z，库排序（en_US）与字节序一致，范围只缩小扫描，结果仍由 like 判定。
  - 网页加课成功后直接进课程群聊（#93 改成停在详情页）；失败仍留在详情页提示重试。
  - 网页课程详情页显示课程简介（与 App 一致）。
- **仍未覆盖**：学科纠错与「同号换学科」两条兜底查询是全表正则扫描，生产单次约 30–40ms，只在没有直接命中时各跑一次，暂不处理。未在生产或真机走查；Danny 列的原始漏搜反馈根因仍未确认。
- **验证**：网页 `npm test` 136 文件／994 项 → build → lint → typecheck 通过；App 代码与 #93 相同，46 项测试、lint、typecheck 通过（12-17 在 #93 上运行）。
- **上线**：#94 合并为 c7a7c7e，12-17 从干净 main 用 CLI 发布生产（cle1，`/api/mobile/v1/courses/suggestions` 未登录返回 401，网页 `/api/courses/suggestions` 未登录跳登录）。EAS production build 8 已提交 TestFlight，待 Apple 处理后真机走查。#93 已随 #94 被 GitHub 标记为已合并。

## 2026-12-09：课程页加课友列表与课程简介，私聊显示共同课程（已上线网站，TestFlight build 7 已提交）

- **App**：课程页（点课程先进的页面）在群聊入口下加「课程简介」（学分、通常开课学期、先修，简介默认收起）和「同课同学」：好友点开看资料，对方已申请点开去处理，其他人可直接加好友（写附言）。私聊最上方加对方资料卡与共同课程。
- **手机接口**：新增 `GET /courses/{id}/members`；课程详情加 `info`；私聊状态原本就返回 `otherMemberId`，App 现在用上。见[移动课程交接](handoffs/mobile-courses-api.md)。
- **网页**：课程页成员栏上方加课程简介，单独流式读取，不改变 `getCourseRoom` 的两次数据库调用。课友列表、好友卡片的共同课程网页原本就有。
- **权限**：课友名单复用网页同源的 `get_course_room` + `list_course_member_relationships`；简介读 `course_catalog` 走既有 RLS（已完成引导、当前学校）。不需要迁移，不新增可见范围。
- **数据**：生产只有 UW–Madison 目录有简介 / 学分 / 先修（4,988 门全有），UMich、MSU 为 0，这两校页面不显示简介块，要等重新导入带简介的目录。
- **验证**：网页 `npm test` 133 文件／951 项 → build → lint → typecheck 通过；App 43 项测试、lint、typecheck、build 通过。未在生产或真机走查。12-09 #91 合并（15d6a20），同日从全新 main 克隆用 CLI 发布生产（cle1；新接口未登录 401、POST 405，路由已上线），随后 TestFlight 正式构建 7（EAS ded701bb）已提交 App Store Connect，待 Apple 处理后真机走查。

## 2026-12-05：密歇根搜「ds」找不到 DATASCI（12-08 已合并，待发布前端）

缩写表没有数据科学：密歇根学科代码是 `DATASCI`（生产 17 门），没有以 DS 开头的课号，搜 `ds` 只剩课名里碰巧含 ds 的结果（Threads、SolidStruct…）。新增缩写 ds / datasci / data science → 密歇根 `DATASCI`；UW–Madison（33 门）和 MSU（32 门）的 `DS` 是另一个学科，按原文搜，不加映射。本次 `npm test` 130 文件／938 项 → build → lint → typecheck 通过。合并后需重新发布前端（App 共用该接口，不用重新打包），未在生产走查。

## 2026-12-05：初始禁词表已入库；内容过滤补上繁体（已合并并应用到生产）

- **词表**：用户已在生产 SQL Editor 填入 81 个词（辱骂、色情、仇恨、威胁、自残煽动等类别，用户确认认可），词本身不进仓库。11-28 条目里“过滤还没有实际作用”自此不再成立；之后还会继续加词。
- **繁体**：原规范化只做全角、大小写和零宽字符，简体词拦不住繁体或简繁混写。用户选方案 B：迁移 `202612050001_content_filter_traditional_to_simplified.sql` 在规范化第一步逐字繁转简（2,476 字，由 Windows 系统繁简转换生成，另补 後/於/麼/麽/裏），用 jsonb 查表；已有词改写为简体，转换后重复的只留最早一条。词表以后只需写简体，见[词表手册](runbooks/content-filter.md)。
- **性能**（本地 PGlite）：2,000 字消息每次检查约 2.3ms → 3.8ms；最初用 `translate` 实现约 46ms，已弃用。
- **测试**：新增 `content-filter-traditional.test.ts`（先跑到上一条迁移造简繁词，再应用本迁移）。
- 12-05 用户确认：Madison 搜「cs」修复（下一条）在生产可用；App 私信修复迁移 `202612030001` 已在生产，私信测试正常。
- 12-05 经用户同意合并 PR #86（`main` `3065f30`）；dry run 确认只有这一条待推，`supabase db push --linked --yes` 应用到生产（`CourseMate-east`）。网页和 App 不需要重新发布。
- **生产只读核对**：迁移历史最新 `202612050001`；`content_filter_to_simplified` 存在，`content_filter_normalize` 已调用它；anon／authenticated 都不能执行这两个函数；词表共 84 个词，查不到常见繁体字（已全部存成简体）。只读角色不能调用判定函数，所以**没有在生产实际验证拦截**，待用户用测试账号发一条繁体禁词确认。

## 2026-12-04：UW–Madison 搜「cs」仍搜不到 Computer Science（12-05 已合并并发布）

PR #65 的缩写表本身没错（`uw-madison` → `COMP SCI`，生产学科代码已核对），但排序把「字面课号前缀」排在「缩写换算出的学科」前面。生产库 Madison `2026-fall` 里字面以 CS 开头的有 CS&D 43 门、CSCS 17 门，共 60 门，占满 50 条上限，COMP SCI 83 门全部被截掉。另一个同类隐患：数据库候选查询把各前缀合在一个 `or` 里按课号排序取 100 行，字母序靠前的前缀会挤掉缩写学科（如密歇根 `cs` 的 EECS）。

- 修复：查询是已知学科叫法时，缩写学科排在字面前缀前（精确课号仍最先）；候选查询改为每个前缀单独取 100 行。不需要迁移或改数据。
- 测试：按生产数量复现的课程服务测试 + 新增 Supabase 适配器测试。本次 `npm test` 130 文件／937 项 → build → lint → typecheck 通过；未在生产网站走查。
- 12-05 经用户同意合并 PR #83（`main` `654ec6d`），从全新克隆的 `main` 用 CLI 发布生产（`dpl_NrEnhnyL6ErNegeaXcxQrwgXLftD`，`course-mate-three.vercel.app` 已指向该部署，函数区域 `cle1`）。网页与 App 接口共用该搜索服务，App 不用重新打包。**未验证**：还没有登录后在生产搜索走查。

## 2026-12-03：App 私信打不开（手机接口读不到私聊已读位置，已修复并应用）

12-02 首个 iOS 内测（TestFlight，连生产）发现：课程群聊正常，打开任何私信都提示无法使用。生产请求日志显示 `GET /api/mobile/v1/conversations/<私聊 id>` 一律 404；Supabase 接口日志显示后端读完 `conversation_members` 就返回，没有调用 `get_direct_conversation_view`。原因：`conversation_members` 只有课程群读取策略（`202609100001`），手机接口 `readMobileConversationState` 以成员身份直接读自己的已读 / 清除位置，私聊里读不到，按“不是成员”返回 404。网页私聊走 security definer 函数，不受影响；手机接口测试用的是模拟数据库，所以没测出来。不是搬库遗漏（11-30 结构比对一致）。

- 迁移 `202612030001_direct_conversation_member_self_read.sql`：私聊成员只能读自己那一行，仍要求能访问该私聊（已完成引导、未停用、是成员）；读不到对方的已读位置。完整迁移链 + 真实 RLS 测试；去掉该迁移时测试全部失败。
- 12-03 经用户同意合并（PR #78）并应用到生产 `CourseMate-east`；应用后只读跑 `scripts/schema-drift-check.mjs`，输出“结构一致”（1,319 个对象）。网页和 App 都不需要重新发布。

## 2026-11-30：生产库与迁移链整库结构比对（差异已修复，12-01 复查一致）

为确认 09-25 搬库没有漏掉触发器以外的东西，只读比对了生产库与完整迁移链（PGlite 从零建）的 1,318 个结构对象：表、字段、RLS、策略、函数定义与安全设置、表和函数授权、触发器、索引、约束、realtime 表全部一致。唯一差异：生产库 `service_role` 能直接执行内部函数 `eligible_direct_message_cleanup`，而 `202609110005` 收回了这项权限，应是搬迁恢复授权时多给的。`service_role` 本身有全库权限，函数也只读，不构成安全问题。

- 迁移 `202611300001_revoke_cleanup_helper_from_service_role.sql` 收回这项权限，可重复执行；清理流程走 security definer 函数，不受影响（有 PGlite 测试）。12-01 经用户同意合并（PR #75）并应用到生产，不需要重新发布前端；应用后只读复查生产，比对脚本输出“结构一致”（1,318 个对象）。
- 比对工具进仓库：`scripts/schema-drift/catalog.sql` + `scripts/schema-drift-check.mjs`，迁移手册第 5 步改为必做的整库比对。Auth 后台设置和数据本身不在比对范围内。

## 2026-11-29：生产库自 09-25 起无法注册新用户（已修复并应用）

建审核账号时发现：验证码通过后立即被登出、提示暂时不可用，重试则提示验证码过期。只读核对生产库：`auth.users` 上只剩 `discard_password_before_email_ownership`，`202609050002` 建的 `bind_member_account_after_email_confirmation` 与 `reject_course_mate_auth_email_change` 都不在。原因是 09-25 搬库只导出了 `public`，触发器没跟过去，迁移历史却登记为已应用。最新的成员账号创建于 09-14，即搬库后没有人注册成功；改登录邮箱的保护也一并失效。

- 修复：迁移 `202611290001_restore_auth_user_triggers.sql` 重建两个触发器，并给已确认邮箱、没有成员账号的用户按域名补登记（生产当时只有 1 个，即审核别名账号）。PGlite 测试模拟搬迁后的状态。
- 迁移手册第 5 步加了 `auth.users` 触发器与孤立用户的核对。
- 11-29 经用户同意已应用到生产：三个触发器齐全、孤立用户为 0，新注册恢复正常；不需要重新发布前端。

## 2026-11-28：App Store 审核账号方案（文档，未建账号）

审核员没有学校邮箱、收不到验证码，无法登录。方案：用学校邮箱的 `+` 别名（如 `name+appreview@umich.edu`）另建一个普通成员账号并设密码，审核员用密码登录；再建一个“同学”别名账号预先互加好友、互发私信，方便审核员试举报和拉黑。每次提交前由我们用验证码登录一次，把 ADR-0011 的 30 天重新算起。不改代码和登录规则。步骤与 App Store Connect 的 Notes 模板见[审核账号手册](runbooks/app-review-account.md)。

- 依据：准入只按 `@` 后的域名判断，`+` 别名已有测试覆盖；2026-11-28 只读查询生产库，开放的域名为 `msu.edu`、`umich.edu`、`wisc.edu`。
- **仍待用户**：确认自己的学校邮箱收得到 `+` 别名，再建两个账号；提交前请丹尼核对 Notes 里写的 App 界面入口名称。如果学校不支持 `+` 别名，需要另走 ADR 给审核账号开例外。

## 2026-11-28：上架前治理功能上线（举报、过滤、停用、政策页、网页注销）

用户同意后按顺序合并 PR #67 → #69 → #68 → #70（`main` `989d91c`），应用迁移，发布前端。

**合并**：#68 与已合并的 #69 在 STATUS 和两个索引文件上冲突，保留了两边。#70 原本叠在 #68 上，合并前改目标为 `main` 并合入最新 `main`。合并后的最终代码 `npm test` 125 文件／919 项 → build → lint → typecheck 通过。注意：默认并行度跑全量测试时，内存数据库测试有 7 个 worker 因内存不足崩溃（不是断言失败），用 `npm test -- --maxWorkers=6` 后全部通过。

**备份**：自动权限检查不允许 Claude 导出生产数据，由用户本人执行 `supabase db dump --linked`，得到仓库外的 `D:\Projects\self_Project\coursemate-prod-schema-20261128.sql`（224 KB）和 `coursemate-prod-data-20261128.sql`（13.4 MB），含用户数据，确认无误后自行处理。

**生产库**（`CourseMate-east`，`xpmkpkplftgtfzecdwpd`）：dry run 确认只有这四条待推；随后 `supabase db push --linked --yes` 依次应用 `202611220001_course_message_reporting`、`202611220002_content_filter`、`202611220003_report_evidence_retention`、`202611230001_member_suspension`。只读核对结果：
- `content_filter_terms`、`member_suspensions` 存在且 RLS 开启，均为 0 行；`behavior_reports.resolved_at`、`report_evidence.redacted_at` 存在，已处理的旧举报都补上了处理时间。
- 5 个新触发器都在（消息、好友申请、资料的过滤；举报处理时间；停用成员改资料）。
- anon 和 authenticated 都不能执行 `contains_blocked_content`、`member_is_suspended`、`redact_expired_report_evidence`、`enforce_content_filter`、`content_filter_normalize`；`admin_*` 停用函数和 `current_member_is_suspended` 只开放给 authenticated。
- 注册 Hook 已包含停用检查，`supabase_auth_admin` 可以执行；`get_member_context` 返回 `suspended`。迁移历史最新一条是 `202611230001`。
- 从生产重新生成 `src/types/database.ts`，与仓库相比只多了新表、新列、新函数（另有 `PostgrestVersion` 14.5 → 14.17），已提交。

**前端**：在 `main` 的全新克隆里执行 `npx vercel deploy --prod`，得到 `course-mate-fun1y5y9j`（`dpl_HANcDSareWKvtFQL1zgHr2BuEh8X`），生产域名已经指向它，`x-vercel-id` 是 `cle1::cle1`。回滚目标：`course-mate-iukzzet7m`（`dpl_9AK6FaU5eVXU9LZFwFrARgCQbR2U`）。旧前端兼容新库，回滚不需要动数据库。

**线上冒烟（未登录）**：`/login` 200，有“登录即表示你同意”；`/privacy`、`/privacy/en`、`/terms`、`/support` 都是 200，都显示 `coursemate89@gmail.com`；`/dashboard`、`/settings`、`/suspended`、`/termsx` 都是 307 跳登录页；移动端 `schools` 200，未带令牌的 `session` 401，`GET reports` 405。

**未验证**：登录后的页面都没在生产走查，包括设置页、网页注销、课程消息举报、过滤拦截、停用流程，因为这些都需要真实账号，注销和停用还会真的改动账号。禁词表仍为空，**过滤还没有实际作用**，等用户在 SQL Editor 运行初始词表。App 端需要丹尼对接：消息 422、`account_suspended`、课程消息举报、设置页结构。

## 2026-11-23：停用（封禁）违规账号

用户按推荐方案确认。分支 `feature/member-suspension`（基于 PR #68 的分支），迁移 `202611230001_member_suspension.sql`：

- **效果**：停用后什么都不能看、不能发。数据库层面让两个既有关口 `has_completed_onboarding()` 和 `current_school_id()` 对停用成员关闭，依赖它们的 RLS、RPC 和 Realtime 都随之关闭；另外单独拦住停用成员修改自己的资料。`get_member_context` 新增 `suspended`。
- **已发内容**保留，管理员按举报逐条删除。
- **注销**：停用期间仍可永久注销。停用记录存邮箱的 SHA-256 哈希，注销后仍在；Before User Created Hook 据此拒绝同一邮箱重新注册，直到解除停用。
- **操作**：`admin_suspend_member`／`admin_unsuspend_member`／`admin_unsuspend_email`，限平台管理员；不能停用自己和所有者，管理员之间只有所有者能停用；每次写审计日志，停用时撤销对方的全部会话。暂时没有 `/admin` 按钮，按[举报处理手册](runbooks/report-handling.md)用 SQL 操作。
- **网页**：停用账号的会话仍算有效（这样才能退出或注销），但读不到成员上下文；登录页会把它带到 `/suspended`，那里有申诉邮箱、退出登录和永久注销。
- **移动端**：受保护接口返回 `403 account_suspended`；登录时返回 403，同时带会话，只用于退出或注销。契约见[移动认证交接](handoffs/mobile-auth-api.md)末节，需要通知丹尼。
- **未应用迁移，未发生产**。迁移会重建注册 Hook 函数（函数名不变，后台配置不用改）。

## 2026-11-23：用户答复上架前问题；设置页与网页注销、公开政策页

用户答复见[待决定事项](policies/privacy-and-safety-open-questions.md)开头的表格。本分支（`feature/privacy-and-governance`，PR #68）新增：

- **`/settings` 设置页**：从“我的”页拆出密码、显示偏好、通知、帮助与政策链接、退出登录；新增**网页永久注销**，复用移动端同一套服务端流程（Auth 重新确认 → 邮箱验证码 → 签名确认和回执 → service_role RPC 一次事务删除）。注销成功后清掉浏览器会话 Cookie，回到登录页并提示“账号已永久注销”。App 的设置页由丹尼按同样结构做。
- **公开页**：`/privacy`（更新内容）、`/privacy/en`（英文版）、`/terms`（用户协议与社区规范，零容忍条款）、`/support`（Support URL）。这三个路径都不经过 proxy；登录页写明“登录即表示同意”。
- **[举报处理手册](runbooks/report-handling.md)**：全体平台管理员处理，24–48 小时内查看，每天查一次数据库。注意 `/admin` 看不到举报，要进 SQL Editor。
- 页面里有三处要等其他 PR 上线才成立：课程消息举报、举报证据一年后删除（PR #67）；内容拦截（PR #69）；“停用违规账号”（功能还没做）。
- **仍待用户**：初始词表定稿、App 是否接入崩溃统计 SDK。2026-11-28 补充：联系邮箱定为 `coursemate89@gmail.com`，已填进代码；处理举报的管理员开 Supabase Developer 账号，同时负责维护词表（见举报处理手册）；封禁见 PR #70。
- **未发生产**；没有在真实账号上走过网页注销（会真的删除账号）。

## 2026-11-22：App Store 上架前的内容治理缺口与隐私政策页（进行中）

对照 Apple 审核指南 1.2（2026-11-22 核对原文：过滤、举报和及时回应、拉黑、公开联系方式；原文没有固定 24 小时时限）补缺口。

- **课程群消息举报**：PR #67（`feature/course-message-reporting`）。新迁移 `202611220001_course_message_reporting.sql` 让课程成员可以举报课程消息，网页课程群聊加了“举报消息”。移动接口契约不变。**迁移未应用到生产，未发生产**，等用户同意。
- **隐私政策页 `/privacy`**：本 PR（`feature/privacy-and-governance`）。公开页面，未登录可访问（proxy matcher 排除，`PUBLIC_PATHS` 也列出）；登录页和“我的”页底部有链接。内容按代码和迁移写成，出处见[事实来源](policies/privacy-policy-sources.md)；页面里“可以举报课程群消息”一句要等 PR #67 的迁移上线后才成立。公开联系邮箱还没决定，页面明确写着“尚未公布”，没有用占位地址。**未发生产**。
- **App 隐私标签草稿**：见[事实来源](policies/privacy-policy-sources.md)末节。
- **待用户决定**（见[待决定事项](policies/privacy-and-safety-open-questions.md)）：内容过滤方案（推荐：发送时拦截 + 数据库词表），谁处理举报、多久回应、联系邮箱、Support URL，举报证据保留期，以及隐私政策里 11 项拿不准的事实。内容过滤和举报处理 runbook 等答复后再做。
- **本次验证**：两个分支各自 `npm test` → build → lint → typecheck 通过，详见各 PR。没有连接生产库或测试库。

## 2026-11-22：内容过滤（发送时拦截 + 数据库词表）

用户确认方案 A：发送时拦截，词表放数据库。覆盖范围按推荐：消息、好友申请附言、显示名和专业。分支 `feature/content-filter`，迁移 `202611220002_content_filter.sql`。

- 检查放在触发器里：学生能绕过网页和 App 直接调用 RPC，所以只有在数据库层检查，才算真正拦截。命中时抛出 `CM001`，网页提示修改，App 收到消息 422 或好友申请／资料 400 加字段错误。维护方法见[词表手册](runbooks/content-filter.md)。
- **迁移不带任何词**，上线前由词表负责人填写。负责人是谁还没定。App 要处理消息接口的新 422，需要通知丹尼。
- **未应用到生产，未发生产。** 隐私政策页（PR #68）和课程消息举报（PR #67）的状态见上一轮记录（这两条在各自分支的 STATUS 里）。

## 2026-11-22：放弃 PWA，手机端只做原生 App

团队试用后对 PWA 效果不满意，决定不再把它当作手机端渠道，见 [ADR-0013](adr/0013-drop-pwa-mobile-channel.md)。下方「下一步」里的 PWA 真机验收作废。iPhone 只有添加到主屏幕的网页才能收网页推送，所以网页推送对手机用户也基本失去意义，手机通知改由原生 App 的 APNs 负责。PWA 相关代码（manifest、Service Worker、离线页、「安装到手机」卡片）仍在生产上，没有删除；要不要移除另行决定。

## 2026-11-21：导入 MSU 与 UMich 课表；搜索与登录改进已上线

**课程数据决定**：用户决定导入两份队友整理的课表，即使它们不是 ADR-0002 指定的授权渠道。新写 [ADR-0012](adr/0012-course-catalog-from-public-pages.md) 取代 ADR-0002：允许使用无需登录的公开页面，绕过访问控制仍不允许。UMich 里 15,430 门来自 Wolverine Access，采集时是否公开可访问还没核实，见 ADR-0012。

**生产导入**（`CourseMate-east`；`supabase db query --remote --file`，每校一个事务，用户已同意写入）：
- MSU：先补 `school_term_settings`（`msu` → `2026-fall`），再写入目录 8,326 行；物化结果新建 8,326、已存在 0、不合规 0。
- UMich 安娜堡：目录 21,196 行；物化结果新建 21,195、不合规 1（`PSYCH 476` 课名 128 字，超过 `courses` 的 120 字上限，只在目录里）。
- 只有课号、学科、编号、课名和来源学期（`source_term` 存的是 CSV 的 `source_period`，其中 Wolverine 来源的是抓取日期，比如 `2026-11-19`）；学分、简介等列为空。
- 数据库核对：msu 8,326 / 8,326、umich 21,196 / 21,195、uw-madison 4,988 / 4,988（目录 / `2026-fall` 课程）。没有在线上网站搜索验证。
- 来源文件是用户通过微信发来的 `msu-courses(1).csv`、`umich-ann-arbor-courses(1).csv`（umich 这份比仓库根目录那份多 206 行），没有提交到仓库。

**搜索与登录改进**（PR #65，已合并为 `main` `26a5134` 并发布生产）：常用缩写搜索（cs → COMP SCI / EECS / CSE 等）、搜索结果显示「2026 秋季 · X 位成员」、密码登录下的「创建账号」入口、按邮箱后缀识别学校、「同学」标签改「好友」、「返回课表」、按页标题。搜索不再每次读整份课表：UMich 2 万多门课，原写法一次搜索要连续发约 43 次请求。
- **迁移**：`202611210001_course_search_member_counts.sql` 先经 `supabase db push --linked` 应用到生产（dry run 确认只有这一条待推）。核对：`get_course_member_counts` 是 security definer、`search_path` 为空、`anon` 不能执行、`authenticated` 可以执行；`umich` 显示名已改；迁移历史最新一条是 `202611210001`。
- **前端**：在 `main` 的全新克隆里执行 `npx vercel deploy --prod`，得到 `course-mate-iukzzet7m`（`dpl_9AK6FaU5eVXU9LZFwFrARgCQbR2U`），生产域名已指向它，`x-vercel-id` 是 `cle1::cle1`。第一次在 git worktree 里发布时，Vercel CLI 读不到分支名，被 `check-production-ref` 拒绝（`course-mate-ll0cpn4t4`，Error）；生产没受影响。以后用普通克隆或主仓库发布，不要用 worktree。回滚目标：`course-mate-fznvi9hq1`。
- **已验证**：合并前 `npm test` 116 个文件 / 871 项 → build → lint → typecheck 依次通过；用户在 PR 预览里看到了「创建账号」入口。上线后 `/login` 返回 200，有「创建账号」，标题是「学校邮箱登录 · CourseMate」；`/`、`/dashboard`、`/friends`、`/profile`、`/courses/*` 未登录时都是 307；部署后 5 分钟内日志没有错误。
- **未验证**：登录后的页面（缩写搜索、成员人数、好友标签、返回课表、页面标题）没在生产走查。

## 2026-11-20：补物化 uw-madison 课表 1,064 门

**问题**：只读核对生产库（`CourseMate-east`，`xpmkpkplftgtfzecdwpd`）时发现，`course_catalog` 里 uw-madison 有 4,988 行，`courses`（`2026-fall`）里只有 3,924 门。缺的 1,064 行全部是 09-15 那次物化（`courses` 最后建课时间 05:18 UTC）之后才写入目录的，`updated_at` 最晚到 09-15 20:59 UTC；课号和课名都在长度限制内，不是被规则跳过的。所以下面 09-15 条目说的"3,924 行都已能搜到"在当时成立，但之后补进目录的课一直没有物化，学生搜不到也加不了。这些行当时具体怎么写进去的没有查到。

**处理**：经用户同意，通过 MCP `execute_sql` 调用 `materialize_catalog_courses('uw-madison')`，返回 `2026-fall` 新建 1,064 门、已存在 3,924 门、不合规 0 门。

**已验证（数据库查询）**：`course_catalog` 与 `courses` 都是 4,988 门，没有遗漏；新建行的 `created_by` 全部为空（系统物化，不是学生建的）。按 [ADR-0007](adr/0007-lazy-course-conversation-creation.md)，课程会话等第一个学生加入时才创建，这次没有一起建。

**未验证**：没有在线上网站搜索或加入这些课程。

**其他数据现状（同日核对）**：`umich` 与 `msu` 的 `course_catalog` 和 `courses` 都是 0 行，`school_term_settings` 里没有 `msu` 的行。仓库根目录有一份未提交的 `umich-ann-arbor-courses.csv`（20,990 门，11-19 生成，只有课号和课名），尚未导入；其中 `wolverine_catalog` 来源（15,296 门）导入前要对照 [ADR-0002](adr/0002-do-not-reverse-engineer-university-course-search.md) 确认取得方式。

## 2026-11-03：密码登录上线（生产库迁移 + 前端发布）

**合并**：PR #61 以合并提交并入 `main`（`7443521`）。

**生产库**（`CourseMate-east`，`xpmkpkplftgtfzecdwpd`）：
- 先用 `supabase db dump --linked` 导出结构与数据到仓库外 `D:\Projects\self_Project\coursemate-prod-schema-20261103.sql`（179 KB）、`coursemate-prod-data-20261103.sql`（3.3 MB），含用户数据，冒烟确认后自行处理。
- `202609260001`（RLS 提速）当年手动执行未登记：只读确认其索引已在生产后，用 `migration repair --status applied` 补登记。
- 预演时发现网页推送 `202610040001` 在生产**从未应用**（表与函数都不存在），与 STATUS 原记录一致但不在原上线清单里；经用户决定与另三条一起上。因其时间戳早于生产最新 `202610050002`，用 `db push --linked --include-all`，依次应用 `202610040001`、`202610260001`、`202610260002`、`202610270001`，全部成功。
- 核对：`member_auth_state`、`push_subscriptions`、`push_dispatches`、`mobile_push_devices`、`mobile_push_jobs` 都在；密码登录 4 个函数、网页推送 5 个函数、`register_mobile_push_device` 各 1 个；`public` 下所有表 RLS 开启；`migration list` 无未登记项。
- 从生产重新生成的 `database.ts` 与仓库 `public` 部分完全一致（只差 `PostgrestVersion` 与 CLI 默认带出的 `graphql_public`），未提交。

**前端**：在干净的 `main` 上 `npx vercel deploy --prod` 得到 `course-mate-fznvi9hq1`（`dpl_3LVbweaN57TMdwzHARWeXSj1qarK`）；生产域名仍停在 `os0mp6m6t`，随后 `vercel promote`，`inspect course-mate-three.vercel.app` 确认已指向新部署。回滚目标：`course-mate-os0mp6m6t`（旧前端兼容新库，回滚不需动数据库）。

**已验证**：线上登录页有「密码登录」标签、密码输入框与首次使用提示，控制台无错误（只看页面文本，未截图）。

**未验证**：验证码登录、设置密码后保持登录、密码登录、输错密码保留邮箱——需真实验证码，由用户在线上走查。网页推送仍关闭（四个环境变量未配）。移动端需对接密码接口；上线后超过 30 天的会话会收到 `401 reverification_required`，需通知丹尼。

## 2026-11-03：生产登录事故（10-27 起约 7 天无法登录），已回滚

**现象**：生产站验证码登录先显示"服务暂时不可用"，再用同一验证码显示"验证码错误或已过期"。

**原因**：2026-10-27 20:28（美东）`redmaker007` 账号在 Vercel 后台把 `feature/password-sign-in`（PR #61，未合并，提交 `37002e5`）的预览 Promote 到生产，得到 `dpl_GPHstFpu4SNbNeTX4H6rfXy7aAWZ`（`course-mate-i1ux9amr7`；Vercel API 记录 `source: redeploy`、`meta.action: promote`）。这段代码依赖迁移 `202610270001`，生产库没有应用。验证码校验成功后调用 `record_email_verification` 返回 404，代码按设计登出并报不可用；同时 `get_member_context` 缺少 `reverification_required`，已登录的会话也全部按需要重新验证处理。验证码已被消耗，所以重试报过期。没有任何 Claude 会话在该时段执行部署（会话记录核对）。

**处理**：11-03 `npx vercel rollback` 回到 `course-mate-os0mp6m6t`（`24e266b`，10-05）；登录页恢复旧文案，用户实测验证码登录正常。生产库未做改动。

**影响范围**：Supabase 日志只能查 24 小时，其中失败调用仅 2 次（均为本次排查）；10-27 至 11-02 期间是否有其他成员登录失败无法确认。

**防再发**：新增 `scripts/check-production-ref.mjs` 并接入 `vercel.json` 的 `buildCommand`，来源分支不是 `main` 的生产构建直接失败。发布只走"合并 `main` → 生产库迁移 → 在 `main` 上 `vercel deploy --prod`"，见[部署手册](runbooks/deploy.md)。

**仍待处理**：
- PR #61 分支的预览 `course-mate-git-feature-password-sign-in-…` 仍连生产库。
- Vercel Preview 环境变量指向生产库，是否改指测试库需在后台决定。
- 回滚后生产域名的自动分配已暂停；11-03 发布时 `--prod` 后仍需 `vercel promote` 才切换，promote 后是否恢复自动分配未核对。

## 2026-10-27：密码登录与 30 天重新验证（PR #61，已于 11-03 合并并上线，见顶部条目）

按主开发者要求：验证码登录后可在「我的」页设置密码（每次设置／修改都要当场输验证码），之后用学校邮箱 + 密码登录；每 30 天按账号强制用验证码登录一次。网页与移动接口一起做。规则与取舍见 [ADR-0011](adr/0011-password-sign-in-with-monthly-email-reverification.md)，移动端接口见[移动认证交接](handoffs/mobile-auth-api.md)末节。

新增迁移 `202610270001_password_sign_in.sql`，已应用到 CourseMate-test 并登记版本、重新生成 `database.ts`；在托管库上模拟验证码会话、未登记的密码会话和 38 天前的旧会话，结果分别为放行、要求重新验证、要求重新验证。本次 `npm test` 113 文件／850 项 → build → lint → typecheck 全通过。

**真实浏览器联调（同日，本地 dev 临时指向测试库，账号 kwongtin@umich.edu）**：未设密码时密码登录被拒；验证码登录成功并登记验证时间（此前 37 天未验证）；「我的」页设置密码成功，指纹与 Auth 哈希一致；退出后错误密码被拒、正确密码登录成功；把验证时间改到 31 天前刷新，被拦回登录页并只显示验证码登录，改回后恢复。联调中发现并修复两处：① 改密码会撤销该账号其他所有会话，原实现又退出了验码用的临时会话，导致当前设备也被登出（数据库会话数为 0）——改为在当前会话上验码并保留新会话，App 端返回新凭据；复测后会话数为 1、浏览器保持登录；② 密码输错后 React 重置表单清空了邮箱，必填校验静默拦下再次提交——改为带回邮箱作默认值。另发现既有问题未改：验证码上下文 10 分钟过期后提示的是"学校或邮箱信息无效"，应提示验证码过期。

未验证：App 端真机（新凭据替换与推送重新登记）；生产库未迁移。注意：仓库根目录的 `.env.local` 指向**生产库**，本地联调前要先切到测试库。上线顺序：先迁移，再发布前端；距上次登录超过 30 天的成员上线后会被要求重新验证一次。


## 2026-10-27：PR #58 审查跟进修复

主开发者接手 PR #58，目标合并。按审查意见改了两处，均直接改本 PR 尚未上线的迁移：

- **注销时举报改为匿名保留**（取代原“默认清除”）：`202610260001` 不再删除相关举报三表，改为置空本人 ID、去掉资料快照、资料举报目标改为 `deleted:<report_id>`；`reporter_id`／`reported_user_id` 改为可空。规则见 [注销接口交接](handoffs/mobile-account-deletion-api.md)。
- **推送入队出错不影响发消息**：`202610260002` 的 `enqueue_mobile_direct_push` 捕获异常后只发 warning 并跳过入队。

另只读核对生产库权限：`postgres` 能删 `auth` 相关表，没有挡住删除用户的外键。

**托管测试库验证（CourseMate-test，ref `cqrlxcxcgrcoamqnjkwu`，us-west-2）**：已应用 `202610260001`、`202610260002`，迁移记录版本号与仓库文件对齐。用两个合成账号（`deletion-test-a/b@wisc.edu`）走真实 RPC 造好友、私信和三条举报，再以 `service_role` 调用 `permanently_delete_member`：返回 completed；A 的 `auth.users`／identities／sessions／refresh_tokens、成员、资料、推送设备、好友申请全部清除；A 的消息变占位，B 的消息保留；三条举报保留并匿名化，举报三表中查不到 A 的 ID、邮箱或昵称。同回执重放返回 completed，换回执返回 not_available；`service_role` 伪造事务开关改证据被拒。随后注销 B 作清理，举报双方均置空、正文保留；原有 7 个账号未动。测试库留下这三条匿名举报和两条占位消息，属预期。`database.ts` 已从该库重新生成（`PostgrestVersion` 保留原值）。本次 `npm test` 110 文件／810 项 → build → lint → typecheck 全通过。

未验证：经 HTTP 接口走真实邮箱 OTP 的完整注销流程、生产库迁移、APNs 真机推送。

**测试库结构核对（2026-10-27）**：CourseMate-test 的迁移历史含仓库全部 30 条（另有一条 `20260915051655` 版本号对齐记录）；按仓库迁移逐项核对，应有的 34 张表、全部函数和 15 个触发器都在，RLS 策略 24 条，与生产相同。测试库比生产多出网页推送（`202610040001`）和本次两条迁移，生产库最新是 `202610050002`。未核对 Auth 配置（准入 Hook、SMTP、令牌时长），以 2026-10-25 条目为准。

## 2026-10-27：App 分支严格 PR 审查与交接

按用户要求对最新 main `e4be133` → `56fca3e` 的整条 App 分支重新独立审查，覆盖 Tickets 1–7、14 提交和 54 个路径。Standards 发现两项 P2，Spec 独立发现其中认证分类项：首次验码明确拒绝混为503，以及私信入队全站扫描设备。`fae4ff1` 已修复；OTP 入口完整区分明确拒绝403、异常／八类畸形响应503，网页默认不变；入队先筛数据库推导的接收者设备，再保留原资格复验。最终两轴针对性复查通过。

本轮最终 `npm test` 110 文件／809 项 → build → lint → typecheck 全通过；本地生产构建 HTTP 边界10项通过，未触发真实OTP／消息／APNs／注销。完整证据、各轴实际运行范围和指纹见 [严格审查](handoffs/mobile-strict-review-20261027.md)，前端／部署／测试配合见 [PR交接](handoffs/mobile-backend-pr-handoff-20261027.md)。以下旧结果按原日期保留。

已授权准备 feature 分支push和PR，不合并main。目标测试库迁移／类型生成、真实托管／并发／APNs／iPhone、客户端缓存和恢复cron仍待验收；永久删除不可逆。Ticket8–10与真实环境验收不因此勾选完成。

## 2026-10-26：阶段 3 后端代码审查及修复复查完成

Ticket 6 永久注销和 Ticket 7 iOS APNs 推送已完成本地实现、交接及独立 Standards／Spec 两轴审查。阶段基线 `fe4b72c` → 初审 `f0fa83b`，28 路径快照／指纹核对。Standards 发现同绑定登记会无条件清掉 pending／retry 通知的 P2；`cba0ee4` 修复为仅账号／会话／token／环境实际改变才清旧任务，同绑定重试保留队列。两轴分别针对性复查通过，无新增确认问题。

最终本次 `npm test` 110 文件／806 项 → build → lint → typecheck 依次通过；生产构建 HTTP 边界 10 项此前已复查通过。完整两轴报告、来源与指纹位置见 [阶段 3 审查记录](handoffs/mobile-stage-three-review-20261026.md)。详细原生通知、注册／解绑、导航和调度交接见 [推送交接](handoffs/mobile-push-api.md)。以下“待阶段 review”均为当时记录，以本节为最新。

仍待真实 Apple／APNs／iPhone、托管 Auth／SMTP／Storage、多连接竞态、网页／原生缓存与通知清理、合法保留例外、恢复 cron 配置、目标迁移及类型重新生成。后端代码符合性通过不等于联合验收或上架通过；无真实推送、远程迁移／删除、购买、push／合并／部署。Ticket 1 延期项继续保留，Ticket 8–10 未实施，不自动跨入下一阶段。

## 2026-10-26：iOS 私信推送 Ticket 7 本地实现，待阶段 review

用户选择 A：直接调用 Apple APNs，沿用阶段 3 当前推理设置。阶段基线 `fe4b72c`，本票起点 `3da1bbe`，在隔离工作树 `tmp/app-readiness` 的 `feature/mobile-auth-api` 实施，起点 clean；原根工作区其他功能改动未纳入。新增第 30 条迁移 `202610260002_mobile_push.sql`：受控设备绑定、消息事务队列、资格复查、租约／退避／失效处理及注销级联；与网页 VAPID 记录分开，不改变聊天写权限。

移动设备 PUT／DELETE、退出先解绑再撤销、APNs HTTP/2＋ES256、固定发送者＋“发来一条消息”提示及独立秘密保护的恢复入口已接线，无新增依赖。前端页面、注册／接收／冷启动／账号切换和运维调度要求见 [原生推送交接](handoffs/mobile-push-api.md)。未手写 database.ts，目标迁移后仍须 CLI 重新生成。

本次 `npm test` 110 文件／805 项通过 → build → lint → typecheck 通过；首次 build 发现环境字面量类型推导问题，修正后通过。数据库验证完整 30 条迁移和注销级联；发送器为真实本地 HTTP/2／临时 P-256 签名验证，HTTP 为真实 Supabase SDK 模拟网络。本地生产构建另验证 HTTP 边界 10 项；发现并修正 Next 空 POST 流被误报 400，定向回归与重新构建／lint／typecheck 通过，真实 HTTP 复查通过。单票轻量检查不代表阶段 3 审查或真机验收通过。

未提供／使用真实 Apple 凭据，未向 APNs 发真实通知、应用远程迁移、购买服务、配置线上恢复 cron 或 push／合并／部署。托管 Auth／PostgreSQL 并发、真机通知／缓存／退出／注销联调及调度启用待办；APNs 接受不等于到达，在途通知无法保证撤回，离线不可达设备可能无提示。Ticket 1 延期不变，Ticket 8–10 未实施。下方历史“Ticket 7 未实施”以本节为准；接下来仅做阶段 3 双轴 review。

## 2026-10-26：永久注销 Ticket 6 已实现，待阶段 review

基于 `fe4b72c` 在隔离工作树 `tmp/app-readiness`、分支 `feature/mobile-auth-api` 实施阶段 3 的 Ticket 6；起点 clean，用户回复“开始”后按当前设置继续。用户两项选择均为 A：默认清理相关举报正文／身份，明确保留例外另定；一次事务删除，失败整体回滚并支持回执查询／重试。[数据清单](handoffs/account-deletion-design.md)先基于原 28 条迁移核查；现新增第 29 条迁移 `202610260001_permanent_account_deletion.sql`，不手改生成的数据库类型，新 RPC 目前使用模块内窄调用端口，目标迁移后仍须 CLI 重新生成类型。

新增本人邮箱验证码核验、明确确认、原子注销及随机回执查询 HTTP 入口；独立于普通学校／资料准入。受控事务清理本人正文／身份、申请配对、相关举报三表及明确审计身份字段，级联资料／关系／订阅与 Auth 身份／会话；保留其他人的原消息、课程与必要非识别占位。普通证据权限仍关闭；owner 未转交或有未清 Storage 对象时明确拒绝，无数据已删。前端必须先保存回执，未知结果先查询，完成后清本人缓存／凭据；详见 [注销接口交接](handoffs/mobile-account-deletion-api.md)。

本次实际检查：注销 HTTP 7 项与完整迁移链 SQL 6 项定向通过；SQL／举报／清理 4 文件／25 项回归通过（此前 SQL 为 5 项）。最终 `npm test` 107 文件／781 项 → build → lint → typecheck 依次通过。本地生产 HTTP 边界 9 项通过，覆盖认证、Cookie 冒充、错误授权、回执格式、JSON 405／Allow 与 404，均 no-store、不设置 Cookie，无真实发码或删除。轻量自检未发现新增阻塞。

未执行远程迁移、真实账号删除、托管 Auth／SMTP／Storage、多连接竞态、iOS 或网页已打开内存缓存联合验收；也未 push、合并或部署。合法保留例外、外部日志／备份与运营导出范围仍须负责人核实，本版默认清理不可直接用于已有明确保留要求的案件。Ticket 1 延期项保留；Ticket 7 未实施，阶段 3 整体双轴 review 待两票完成，不自动开工其他票。

## 2026-10-25：移动 API 阶段 2 后端实现及双轴代码审查完成

阶段 2 的 Tickets 2–5（课程、好友、消息、举报）已完成本地后端实现与详细前端交接；不是原生客户端或完整联合验收完成。基线 `bd1d557` → 初审 `67d22bd`，24 个阶段文件及必要调用者由两个独立 reviewer 分别审查 Standards 和 Spec。两轴各发现同一项 P2：大写会话 UUID 可成功发送却因回执字符串比较误报 503，clientMessageId 大小写也可能妨碍 pending 匹配。

修复提交 `a0da6294d82fd4c424144c5a6f43b7ac29278af8`：移动消息入口校验后统一两种 UUID 为小写；保留身份／目标验证与当前 RLS 可见性检查。先新增失败回归再修复，3 文件／34 项定向通过；两轴均完成指纹核对和针对性复查，原 P2 解决，无其他新增阻塞。最终 `npm test` 105 文件／768 项通过 → build → lint → typecheck 依次通过。版本、两轴报告、快照／指纹与未验收边界见 [阶段审查记录](handoffs/mobile-stage-two-review-20261025.md)。以下各票“待阶段 review”为当时记录，以本节为最新结论。

仍待真实账号、iOS 页面／本机缓存、托管 PostgreSQL 多连接竞态、推送实际投递与运营处置验收；课程消息举报、过滤、审核响应／公开联系渠道、跨目标限流及证据保留政策的发布缺口见 [举报交接](handoffs/mobile-reporting-api.md)。Ticket 1 延期及首次验码失败分类遗留继续保留；永久注销／证据清理和原生推送分别属于 Ticket 6／7。未 push、合并、部署或写远程业务数据；阶段边界交接，不自动进入 Ticket 6。

## 2026-10-25：移动举报 Ticket 5 已实现，待阶段 review

基于 `344f328` 在 `feature/mobile-auth-api` 的隔离工作树新增 `POST /api/mobile/v1/reports`，复用既有举报服务、目标权限与受控 RPC。只接受目标类型／ID、原因和说明；身份来自 Bearer，证据与被举报人由数据库推导。UUID 归一、bigint 字符串精度、pending 重试、畸形响应和私密错误均有检查；不新增迁移、依赖、审核权限、处罚或限流政策。详见 [移动举报交接](handoffs/mobile-reporting-api.md)。

本次实际检查：移动举报 24 项；移动／举报服务回归 4 文件／31 项；完整迁移链、举报与私聊清理 4 文件／44 项通过。最终 `npm test` 105 文件／767 项 → build → lint → typecheck 依次通过；生产构建本地 HTTP 边界 7 项通过，覆盖认证、Cookie 冒充、错误授权、JSON 405／Allow 和 404，均 no-store 且不设置 Cookie。SQL 实际验证目标可见性、本人身份、被举报者不可读、证据／留存链、清除后拒绝，以及课程消息举报尚不支持。轻量检查未发现新增阻塞，待执行阶段 2 的双轴 review。

发布缺口已逐项记录：课程消息举报、内容过滤、审核处置与响应负责人、公开联系渠道、跨目标限流，以及证据保留依据／期限。现有三表受控落库及可定位不等于已有审核工作台；举报不自动拉黑／处罚；证据不可变触发器与消息留存外键对 Ticket 6 的永久注销有实际约束，未擅自删除或无限保留。本票不表示 App Store 条件已满足。

未提交远程真实举报、修改处置或关系数据，未验证真实账号、运营处理、PostgreSQL 多连接竞态及 iOS；未 push、合并或部署。Ticket 1 延期项保留。Ticket 5 是阶段 2 最后一票，后续只做本阶段审查，不自动进入 Ticket 6。下方历史票据的“Ticket 5 未开始”以本节最新状态为准。

## 2026-10-25：移动聊天 Ticket 4 已实现，待阶段 review

基于 `67f3d6e`，在 `feature/mobile-auth-api` 的隔离工作树实施同属阶段 2 的 Ticket 4。新增课程／私聊会话列表与状态、精确字符串消息 ID 的历史分页／有界补拉、受控幂等发送、本人私聊已读／清除及缓存 ID 重新校验。复用既有 RLS 与 RPC，无新增迁移、依赖或 messages 直接写权限；确认的私信发送沿用已有网页推送调度，实际推送未验收。

清除后重试原发送 UUID 时，再经过当前 RLS 校验回执；不可见则只确认请求已处理，不回传旧正文。恢复协议要求重新核验已缓存 ID、覆盖区间重扫、按 ID 合并和淘汰过期响应，防止旧正文恢复或迟提交消息遗漏。接口、字段、原生页面与失败处理详见 [移动聊天交接](handoffs/mobile-messages-api.md)。永久注销最终删除／占位及物理删除后 UUID 重放边界由 Ticket 6 联合验证，不能将本票视为注销已实现。

本次实际检查：移动聊天定向 23 项及完整迁移链 SQL 7 项通过；最终 `npm test` 104 文件／742 项通过 → build → lint → typecheck 依次通过。本地生产构建 HTTP 边界 10 项通过，覆盖 8 个消息入口认证、Cookie 不能冒充 Bearer、JSON 405／404，均 no-store 且不设置 Cookie。SQL 验证实际 RLS、幂等／冲突、个人清除、拉黑、删除可见性和退课收权；轻量检查未发现阻塞。

未写远程业务数据，未验证真实账号／设备、推送投递和 PostgreSQL 多连接竞态；未 push、合并或部署。Ticket 1 延期项继续保留；阶段 2 的 Ticket 5 与整阶段双轴 review 待办，原生 UI／本机缓存验收未完成。下方各票记录保留其当时状态，以本节及 Notion 最新记录为准。

## 2026-10-25：移动好友 Ticket 3 已实现，待阶段 review

基于 `7334c01`，继续在 `feature/mobile-auth-api` 的隔离工作树实施同属阶段 2 的 Ticket 3。新增好友／屏蔽专门列表、本人好友详情、精确邮箱 POST 发现、申请与响应、本人拉黑列表、备注／屏蔽／拉黑／删除移动入口；复用既有 service／RPC，无新增依赖或迁移，不改好友网页、学校授权、历史保留或消息投递语义。只有服务端确认 sent 才沿用既有网页申请推送调度；不新增原生好友申请通知。

当前学校、新申请同校限制、跨校已有历史与自我保护例外继续由 RPC 授权。找人邮箱不进入 URL 或响应；操作结果区分冲突、限流、禁止与成功，未知／畸形成功结果不报成功。分页与 Ticket 2 共用原有规则。前端逐页要求、字段、按钮、跨校／拉黑限制和缓存契约见 [移动好友交接](handoffs/mobile-friends-api.md)。好友列表 sendStatus 不代表消息发送的完整资格，需由后续消息接口重新确认。

本次实际检查：移动好友定向 23 项；好友／网站／SQL 跨校与关系回归 6 文件／82 项通过；最终 `npm test` 103 文件／718 项通过 → build → lint → typecheck 依次通过。本地生产构建真实 HTTP 边界 14 项通过，验证全部好友入口认证、Cookie 不能冒充登录、找人只接受 POST、JSON 405／404、no-store 与不设置 Cookie。轻量检查未发现阻塞。

未发送真实申请或修改远程关系数据，未验证真实账号／设备、网页推送投递与 PostgreSQL 多连接竞态；未 push、合并或部署。Ticket 1 延期测试继续保留；阶段 2 的 4–5 未实施，整阶段双轴 review 尚未启动。原生 UI 和消息读写不在本票交付。

## 2026-10-25：移动课程 Ticket 2 已实现，待阶段 review

基于 `bd1d557` 在隔离工作树 `tmp/app-readiness`、分支 `feature/mobile-auth-api` 实施；用户明确将 Ticket 1 剩余测试延期。新增移动课程本人列表、当前学期搜索、详情、加入／退出和受权会话入口。学校与用户取自 Bearer 成员上下文，资料未完善返回 403；移动入口明确拒绝跨校和旧学期写操作。分页和退出后缓存／权限恢复契约见 [移动课程交接](handoffs/mobile-courses-api.md)。原生页面及消息读写未计入本票。

搜索和加退课的 Supabase 适配器从网页工厂抽出供两端复用；既有匹配排序、写入失败语义、RLS 与会话惰性创建保留，无新增依赖或迁移。本次实际检查：移动课程定向 22 项通过；完整 `npm test` 102 文件／695 项通过 → build → lint → typecheck 依次通过。实际本地生产构建 HTTP 检查 7 项通过，覆盖五个课程入口认证、Cookie 不能冒充 Bearer、错误方法 JSON 405 及未实现路径 JSON 404；无 Cookie 写入，均 no-store。

本票轻量检查未发现阻塞；阶段 2 的 Tickets 3–5 尚未实施，整阶段双轴 review 未启动。未 push、合并、部署或写远程业务数据；真实账号课程联调、多连接 PostgreSQL 竞态与 iOS／缓存验收未做。Ticket 1 原有剩余项继续保留，不因本票实施而标为通过。

## 2026-10-25：CourseMate-test 环境配置与初步联调

用户指定 `CourseMate-test`（`cqrlxcxcgrcoamqnjkwu`，us-west-2）为测试环境；生产 `CourseMate-main` 未修改。测试库补齐 6 条仓库迁移并登记历史，Auth 用户、成员、资料均仍为 7 条；成员上下文 RPC 禁止 anon、允许 authenticated。访问令牌有效期由 3600 调整为 900 秒，保留 6 位／600 秒 OTP、自定义 SMTP、准入 Hook 和 60 秒重发间隔。

隔离工作树已通过忽略的 `.env.local` 连接此测试库。本地移动接口读取 3 所学校成功，未登录、伪造 Bearer、Cookie 冒充、输入与请求边界已检查。实测发现格式错误的 refreshToken 被误归类为 503，已修复并复测为 401／session_invalid；新增定向回归通过，全量 101 文件／673 项测试、build、lint、typecheck 依次通过。

随后用户提供学校邮箱并在本地验证页输入验证码，11 项真实单会话检查全部通过：收信后验证码登录、成员／本人资料读取、空昵称校验、按原值保存及重读、正常刷新、刷新后读取成员、当前设备退出、退出后刷新被拒绝。资料内容未变，测试会话已退出。首次资料补全、双设备隔离、自然到期、成员失效及临时故障联调仍未验收。详见 [测试记录](handoffs/mobile-auth-test-20261025.md)。未发布移动接口或验证 iPhone 原生端。

## 2026-10-22：移动认证阶段 1（本地功能分支）

`feature/mobile-auth-api` 基于主线 `e4be133` 实施 Ticket 1，尚未合并或部署。新增 `/api/mobile/v1/` 学校、验证码、会话刷新、可信成员、本人资料与当前设备退出 HTTP 入口；复用既有账号、学校准入及资料规则，网页 Cookie／Server Actions 保留。无数据库迁移或新增依赖。

接口与原生前端接入要求见 [移动认证交接](handoffs/mobile-auth-api.md)。刷新后先保存整对新凭据，再查询成员状态；临时网络故障不等于账号失效。原生页面、安全凭据存储、本地缓存和推送不在本票实现范围。

本次本地检查：最终全量 `npm test` 101 文件、672 项通过；随后 `npm run build`、`npm run lint`、`npm run typecheck` 依次通过。生产构建的本地 HTTP 检查确认：未带 Bearer 的 session/profile 返回 JSON 401，未知移动路径 JSON 404、错误方法 JSON 405；没有 Cookie 登录或 HTML 重定向。移动接口及 Proxy 定向回归 21 项、审查新增的会话到期回归分别通过；具体最终结果记录在 Notion Ticket 1。

阶段代码审查：Standards 未发现实质问题；Spec 初审发现服务端 `session_expired` 被误归类为暂时故障，已修复并由独立 reviewer 定向复查通过。上述最终全量检查包含修复。代码符合性已审查，真实环境验收仍按下段保留；未 push、合并或部署。

尚未完成托管 Supabase 真实 OTP、刷新／多设备联调、真实配置核对或 iPhone 验证；本地 SDK 模拟网络测试不能替代这些验收。阶段 review 状态另行记录，不能将本节当作已完成上架准备。以下既有主线及生产记录保留原日期，不代表本分支已发布。

## 既有主线及生产记录

核对日期：2026-10-04（Figma 新界面与 PWA 上线，网页推送代码已合并但关闭）。代码基线：`main` 的 `d0ec175`（PR #57 合并后）；生产前端是 `main` 的 `d68f54e`（PR #56 合并后手动发布，`dpl` 对应 `course-mate-ffba2jzto`），不含 #57；上一版 `course-mate-8al81vxhb`（`main` `f6bf06d`）可作回滚目标。
本页区分代码基线与生产状态；生产状态以下方带日期的条目为准，其中 2026-09-25 的搬迁条目是当前生产数据库的起点。当时的操作、证据与待办清单见[发布交接](handoffs/release-20260925.md)。

## 代码已实现

| 模块 | 范围 |
|---|---|
| 认证与资料 | 学校精确邮箱域名、六位 OTP、成员绑定、会话与当前设备退出；首次登录强制补全资料；成员会话本地验签并由 `get_member_context` 一次读取成员账号（[ADR-0009](adr/0009-verify-access-token-locally.md)） |
| 课程 | 大厅搜索、加入退出、课程群聊、历史分页、Realtime 与断线补拉、旧学期归档；课程会话改为学生首次加入时才创建（见 [ADR-0007](adr/0007-lazy-course-conversation-creation.md)） |
| 好友与私聊 | 好友申请、备注、隐藏、删除、双向拉黑；课程成员批量关系摘要、关系降级；私聊、未读、已读位置与个人历史清除 |
| 可靠发送 | 课程与私聊共用发送 RPC、客户端 UUID、幂等约束、失败保留与按失败类型重试、响应和 Realtime 去重 |
| 举报与清理 | 行为举报、不可变证据、举报消息保留；双方清除满 720 小时后的受控物理清理，默认 dry-run |
| 平台管理 | `/admin`、所有者与管理员、学校域名、课表导入、学期切换与审计；管理员跨校测试（课程、好友与私聊按当前学校判断，见 [ADR-0006](adr/0006-admin-cross-school-testing.md)） |
| 延迟显示 | 个人资料页「显示偏好」开关（只存本机浏览器，不进数据库）；开启后页面左下角显示两个毫秒读数：**网络**（HEAD 静态图标，不经函数与数据库）与**服务**（GET `/api/ping`，含 proxy 的登录校验与 Supabase 往返）。每 15 秒测一次，标签页在后台时暂停，换页立即重测；未登录时只显示网络读数 |
| 新界面 | Figma 原型的 6 页（登录、大厅、课程群聊、消息与好友两栏、我的）已移植，含导航外壳（桌面左栏、手机底栏）与深色模式（PR #44–#49，已上线） |
| PWA | `manifest`、图标、`viewport-fit=cover` 与安全区、Service Worker（只提供可安装条件和断网离线页，不缓存页面与接口）、「我的」页的「安装到手机」卡片（PR #55、#56，已上线；**2026-11-22 放弃这条渠道**，真机验收不再进行，代码暂留，见 [ADR-0013](adr/0013-drop-pwa-mobile-channel.md)） |
| 网页推送 | 私聊与好友申请通知：订阅表、只授权 `service_role` 的认领函数、发送器、开关（PR #57，已合并，**生产关闭**：迁移 11-03 已应用、代码已随 11-03 前端发布，四个环境变量未配；见 [ADR-0010](adr/0010-web-push-via-restricted-rpc.md)、[启用手册](runbooks/web-push.md)） |

学习搭子、笔记共享尚未开发；举报证据已实现不代表内容审核后台已交付。

## 生产发布暂停与待办

- **生产数据库已搬到新 Supabase 项目（2026-09-25，us-west-2 → us-east-2）**：新项目 `CourseMate-east`（ref `xpmkpkplftgtfzecdwpd`）；旧项目 `CourseMate`（ref `cqrlxcxcgrcoamqnjkwu`）停写后原样保留，作为切换时刻的快照与回滚对照，观察几天确认稳定后再删，并把新项目改名回 `CourseMate`。步骤与踩坑见[迁移手册](runbooks/migrate-supabase-project.md)。
  - **数据核对**：`supabase db dump`（roles / schema / data）→ `psql --single-transaction` 导入。`auth` 与 `public` 共 30 张表的行数与旧库逐表一致（`auth.users` 7、`messages` 30、`course_catalog` 4988、`courses` 3924）；Realtime 发布仍只有 `messages`，RLS 策略 24 条，public 函数 69 个，均与旧库一致（下面补应用 `202609160001` 后为 70 个）。Storage 与 Edge Functions 本来为空，未迁移。
  - **授权被新库默认值重置，已修复**：导入后 `anon` 能执行几乎全部 public 函数（dump 的 `REVOKE ... FROM PUBLIC` 清不掉新库对 `anon`/`authenticated` 的单独授权）。已按 `schema.sql` 里的授权记录清空后逐项重放，并把 `postgres` 在 `public` 的函数与表默认授权改回旧库状态。复查：`anon` 只剩 `enabled_school_id_for_email_domain`，`authenticated` 可执行函数 47 个（补应用 `202609160001` 后为 48 个），表、列、序列权限与 dump 记录一致；`messages` 只有 `authenticated` 的 `select`。
  - **Auth 后台项在新项目重配**：Before User Created Hook、自定义 SMTP、邮件模板、OTP 参数、URL 配置不随 dump 迁移。Hook 已用 `attacker@gmail.com`、`x@sub.wisc.edu`、`x@wisc.edu.evil.com` 实测，均返回 403；学校域名与 `schools.enabled` 随数据迁移（`wisc.edu`、`umich.edu`、`msu.edu` 均已启用）。所有用户因 JWT 密钥变化需重新登录一次。
  - **前端已切换**：Vercel Production 与 Preview 的 `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`（Config 类型，publishable key）已换成新项目，Development 环境没有这两个变量；切换当时的生产 deployment 是 `dpl_J3VaZyb1VTobwhb2k6VTsPMywmET`（2026-09-25 01:24 UTC 在 Vercel 后台对生产部署执行 Redeploy 并取消构建缓存得到，没有发布新代码）。其后依次为 `dpl_4zBCQuuUcoVjibpBHoLHzrFVAVRo`（02:08 UTC，Promote 了 `feature/latency-indicator` 的预览，Vercel 用生产环境变量按 `e82efff` 重新构建，含延迟显示，但不含 `cle1`）和 `dpl_7ENR16XM2RDTo7TQfuS9MLFrpQ4n`（02:20 UTC，在合并后的 `main` `5edd148` 上执行 `npx vercel deploy --prod`，带上了 `cle1`；之后又有新的生产部署，当前生产见下面「本地验签与课程、私聊页并行取数」）；后两次都是前端改动，数据库不变。切换后登录收验证码、课程列表、发消息、加入课程、Realtime 冒烟通过，新项目日志确认这些请求（`/auth/v1/verify`、`send_conversation_message`、`/realtime/v1/websocket` 等）落在新库，聊天历史保留。回滚：把 Production 变量改回旧项目并重新部署；切换后新库里的写入不会回到旧库。
  - **迁移历史表**：dump 不含 `supabase_migrations`，新库已用 `supabase migration repair` 登记仓库里全部 23 条迁移，`supabase db push --dry-run` 显示 "Remote database is up to date"。旧项目那条 `20260915051655` 记账行未带过来，是有意的。
  - **`vercel.json` 增加 `regions: ["cle1"]`**（Cleveland，贴近 us-east-2）；此前草稿里的 `pdx1` 对应旧区域，且缺逗号导致 JSON 不合法。`git.deploymentEnabled.main = false` 保持不变，合并到 `main` 不会自动上线。已随 `dpl_7ENR16XM2RDTo7TQfuS9MLFrpQ4n` 生效：线上 `x-vercel-id` 由 `cle1::iad1` 变为 `cle1::cle1`；同一部署对 `/login` 的服务端请求已在新项目日志里看到，读的是新库。注意：对预览部署点 Promote 是重新构建，构建自那个预览的提交，**不含 `main` 上之后才合并的改动**（这次的 `cle1` 就因此漏了一轮），要发 `main` 的当前状态用 `npx vercel deploy --prod`。
  - **仍待处理**：① 搬迁使用的两个数据库密码曾出现在会话记录里，需重置；② 旧项目的保留与删除时点；③ 旧库沿用至今的表级授权偏宽：`anon` 与 `authenticated` 对 `member_accounts`、`schools`、`school_email_domains` 有表级全部权限（含 `truncate`、`trigger`），实际写入被 RLS 挡住（三张表只有 `select` 策略），已原样迁移，尚未收紧，需先确认前端只读这三张表再用迁移收窄；④ 生产仍没有平台备份（新项目同为免费版），搬迁用的 dump 已按手册删除，含用户数据。
- **成员会话合并读取（迁移 `202609250001` 已在新项目应用并登记，前端已于 2026-09-25 发布）**：新增 `public.get_member_context(candidate_domain text)`（`security invoker`，只授予 `authenticated`），把绑定学校、邮箱域名对应的开放学校、当前学校与 onboarding 状态一次取回。动机来自 2026-09-25 的实测：延迟显示里「服务」读数稳定约 255ms、偶发 300–1200ms；函数本身只多约 12ms，Supabase 侧每次处理中位数约 29ms，开销主要是每个请求里串行的 Supabase 往返：proxy 3 次（`auth.getUser`、`member_accounts`、开放学校 RPC），页面渲染的 `getCurrentMember()` 再串行 5 轮（其中 `auth.getUser` 重复了一次）。合并后 proxy 与页面各 2 次（`auth.getUser` + 1 次 RPC）；大厅首页的平台身份、学校名、课程、私聊未读四路互不依赖，改为同时发出。语义不变：仍要求 Auth 用户存在、成员账号绑定一致、邮箱域名对应同一所开放学校，任何出错都按未登录处理（fail closed）。另发现 `cle1` 上线后，proxy 里的 Supabase 调用仍有约 87% 来自 us-east-1（用日志里的调用方 IP 对照 AWS 地址段得出，推断 proxy 在边缘节点而非 `regions` 指定的函数区域运行），所以减少调用次数比换区域更有效。**发布顺序：必须先在生产应用迁移，再发布前端。** 新前端的 proxy 依赖这个函数，函数不存在时所有请求都会按未登录处理（全员被踢回登录页）；旧前端不调用它，迁移可以先行。**2026-09-25 状态**：函数已在新项目建好，属性核对无误（`security invoker`、`stable`、`search_path` 为空，`anon` 与 PUBLIC 不可执行，只有 `authenticated` 可执行），并在真实数据上逐成员对照：7 个成员的结果与原来四次独立查询完全一致，没有登录身份时返回 0 行；`src/types/database.ts` 已从新项目重新生成；迁移历史已登记（新项目 24 条）。**前端发布**：03:37 UTC 先在后台对 `feature/faster-member-session`（`e4fd5dc`）的预览点 Promote，得到 `dpl_2q2psgmAqSLbi3WTeTtJdsYoiANh`；随后合并 PR #35，03:47 UTC（美东 23:46）在 `main` `5254715` 上 `npx vercel deploy --prod` 得到 `dpl_TZFBsJYmAibtT96YYg2tRFjLBbdD`，两次代码相同（此后又有新部署，见下一条）。**效果**：用户在线上实测「服务」读数由约 255ms（偶发 300–1200ms）降到平均约 170ms（最低 135、最高 400），与每次校验少一轮往返（每轮约 75–85ms）吻合；这是单人单机的读数，样本不大，而且只覆盖 proxy 这条路径，页面渲染那 5 轮变 2 轮的收益没有单独测量。新项目日志佐证新流程在按预期工作：部署后 `get_member_context` 与 `auth/v1/user` 各 161 次、全部 200，与旧的 `member_accounts` 单独查询已经消失，没有 4xx。**后续**：剩下那次 `auth.getUser()` 已在 PR #37 改成本地验签，见下一条。
- **本地验签与课程、私聊页并行取数已发布（2026-09-25）**：PR #38（课程页、私聊页互不依赖的查询并行：`resolveJoinedCourse` 4 轮 → 2 轮，`getCourseRoom` 校验后 5 步 → 2 步，私聊页 2 轮 → 1 轮）与 PR #37（`auth.getClaims()` 本地验签，不再调用 `/auth/v1/user`，见 [ADR-0009](adr/0009-verify-access-token-locally.md)）已合并，04:08 与 04:10 UTC 先后发布，**当前生产 `dpl_6s4D3ELqoP5bJ7ZgPi844BCG6acU`（`main` `64b0904`）**，上一版 `dpl_FUC5KoajAs9X3t9tHSMxYJ3oijVQ` 只含 #38，可作回滚目标。
  - **代价与缓解**：别处退出登录后，令牌最长还能用 15 分钟。已在 Supabase 后台把 Access token expiry time 从 3600 改为 900 秒，日志里重新登录后签发的令牌 `expires_at − issued_at` 为 900，设置已生效；后台删除用户仍立即生效（每次读成员账号）。新建或搬迁项目必须重设这个值，见[新建项目手册](runbooks/new-supabase-project.md)。
  - **私聊页行为变化**：会话没授权时，消息接口现在也会被同时调用一次；两个接口各自由数据库授权，页面只在两者都成功时才渲染，否则 404。
  - **效果（日志，单次抽样）**：课程页一次加载在 Supabase 侧的调用，从迁移当天旧代码的约 1.4s（几乎全串行）降到约 0.21s，且没有 `/auth/v1/user`；部署后 `get_member_context` 155 次全部 200、无 4xx（唯一一次 409 是资料保存"先 insert 再 update"的预期行为）；`jwks.json` 拉取 8 次（每个新函数实例首次一次）。#37 之后的「服务」读数没有记录。
  - **尚未做**：在 `get_member_context` 里检查令牌的 `session_id` 是否还在 `auth.sessions`，恢复"退出登录立即失效"（见 ADR-0009，加入封号或强制下线功能时应当做）；管理页 `requireStaff` 等其他串行取数。好友页本来就是并行，发课程消息不经过会话解析，都不需要改。详见[发布交接](handoffs/release-20260925.md)。
- **RLS 策略提速与外键索引已上生产（2026-09-27，PR #42，关闭 #40、#41）**：迁移 `202609260001_rls_initplan_and_fk_indexes.sql` 把 14 条策略里不随行变化的 `auth.uid()`、`has_completed_onboarding()`、`current_school_id()` 包成 `(select ...)`，每次查询只算一次；逐行函数 `is_course_member(course_id)`、`shares_course_with(id)` 不变。另外给 13 个外键补了索引。
  - **应用前**：本地在 PR 分支上跑 `npm test`（84 个文件、567 项）、build、lint、typecheck，全部通过；只读核对生产 14 条策略的原定义与仓库迁移一致，原定义已留作回滚依据。
  - **应用方式**：由 redmaker 在 Studio SQL Editor 手工执行。注意本地 `supabase/.temp/project-ref` 仍指向旧项目 `cqrlxcxcgrcoamqnjkwu`，`--linked` 的 CLI 命令会打到旧库，使用前先 `supabase link` 到新项目。
  - **应用后核对**：14 条策略在 `pg_policies` 中都已是 `( SELECT ... )` 形式，角色（`authenticated`）与命令不变，其余条件一字不差；13 个索引都在 `pg_indexes` 里。Performance Advisor 显示 `auth_rls_initplan` 11 → 0、`unindexed_foreign_keys` 13 → 0。Unused Index 从 5 条增加到 18 条，多出的正好是 13 个新索引（刚建还没被用过），按约定不删；两条 Multiple Permissive Policies 保留，另开任务讨论。
  - **仍待处理**：① 迁移历史表还没有登记 `202609260001`（手工执行不会自动记账），需补一行 `insert into supabase_migrations.schema_migrations (version, name) values ('202609260001', 'rls_initplan_and_fk_indexes');`；② 测试组冒烟：课程大厅、加入与退出课程、好友页、个人资料；③ 没有测量上线前后的延迟变化。
- **Issue #29 的迁移曾漏应用，2026-09-25 已在新项目补上**：`202609160001_course_member_relationships.sql` 新增受限批量关系摘要，并修正 active 好友在拉黑状态下的身份优先级；前端课程成员、邮箱搜索与私聊失败展示已接入。2026-09-20 本地验证通过：74 个测试文件、457 项测试及构建、lint、类型检查。发布必须先应用 migration，再发布依赖该 RPC 的前端，并从目标 Supabase 重新生成 `src/types/database.ts`。**2026-09-25 核实**：线上前端已经在调用该 RPC，数据库却一直没有这条迁移（旧库 dump 里没有该函数），课程页成员关系请求返回 404；搬库当天在新项目补应用，两个函数均为 `SECURITY DEFINER`、`search_path` 为空、`anon` 无执行权，之后课程页请求恢复 200。`src/types/database.ts` 已在 2026-09-25 随成员会话合并读取的改动从新项目重新生成，补上了此前缺少的 `list_course_member_relationships`。
- **Issue #30 与 #29 共用功能分支和后续 PR**：私聊请求 15 秒未返回时从“发送中”降级为可重试失败；重试沿用原 `clientMessageId`，迟到成功优先并忽略重复回执。上述完整验证同时覆盖 Issue #30；尚未发布。

- **Vercel Git 集成已连接，生产分支是 `main`。** 当前生产 deployment 为 `dpl_GRDM8T2uzj4VqswkCnHT1JVfochf`，提交 `2b3cb4e`。此前“未连接”的记录已过时。
- **新版已上线（2026-09-12）**：从 `main` 的 `4607e6e`（PR #25）手动 `vercel deploy --prod`，生产 deployment 为 `dpl_9i1xfZpdyp9fcJ648RMbLTdnZ5Zu`。上一版 `dpl_GRDM8T2uzj4VqswkCnHT1JVfochf`（`2b3cb4e`）是前端回滚目标；回滚前端不会回滚数据库。未登录冒烟通过，登录后的完整验收仍待进行。
- **`vercel.json` 仍暂停 `main` 的 Git 自动部署**：合并代码不会自动上线，发布需要手动 `npx vercel deploy --prod`。数据库已与代码一致，是否单独提交解除暂停待决定，按[部署手册](runbooks/deploy.md)。
- **生产数据库已迁移（2026-09-12）**：发布前只读盘点确认生产结构对应前 11 条迁移（见[发布盘点](handoffs/release-preflight-20260912.md)），随后 9 条待执行迁移 `202609100006`–`202609120002` 已按顺序在生产执行，每条单独一个事务；执行前实测过失败会整体回滚、执行角色为 `postgres`。执行后核对：表 29 张，未登录只能执行 `enabled_school_id_for_email_domain`，两张限流表 RLS 保留，Realtime 仍包含 `messages`，原有各表行数不变。迁移历史表已建立并登记全部 20 条，今后 `db push` 可正常判断。详见[发布记录](handoffs/release-20260912.md)。
- **生产没有平台备份**（免费版，备份列表为空）。本次执行前导出了 public 全部数据到仓库外 `D:/Projects/self_Project/CourseMate-backups/`，并用该副本在 PGlite 完整演练 9 条迁移。两张限流表的 RLS 仍只存在于线上，需补一条迁移声明。
- 本地、Vercel 预览与生产均连接同一 Supabase 项目；localhost 调试写操作也会影响该数据库。升级演练需隔离环境。两校当前学期均为 `2026-fall`。9 月 12 日迁移前的生产数据：成员 4 人、资料 3 份、课程目录与当前学期课程各 24 门、消息与好友关系均为 0。完整课表仍待提供并预演。
- 所有者初始化、正式课程数据导入、生产 Realtime、多浏览器会话与 PostgreSQL 多连接竞争仍待验收；**Issue #19 保持未完成**。认证剩余边界见 Issue #7。
- **课程会话惰性创建迁移已上生产（2026-09-15）**：`202609140001_lazy_course_conversation_creation.sql` 把课程会话创建时机从"建课/物化目录时"改为"第一个学生加入时"。应用时确认清理了 23 个此前"建课时就建、但从来没人加入过"的空课程会话（清理前只读核对过：这些行只有 `conversation_id`/`course_id` 关联，不含任何成员或消息数据）。
- **权限收口迁移已上生产（2026-09-15）**：`202609150001_permission_hardening.sql`——补声明两张限流表已在线上生效的 RLS、收回 11 个内部触发器函数的 `PUBLIC`/`anon`/`authenticated` 执行权（含推翻 `202609100005` 当时对触发器函数"怕影响触发"的保留意见，见 [ADR-0008](adr/0008-permission-hardening-and-direct-message-visibility.md)）、把新表默认权限改成对 `anon`/`authenticated` 不可见、收回 `messages` 表的直接 `insert/update/delete`（此前课程消息能绕开可靠发送 RPC 的幂等 UUID 直接写表）、私聊 `messages` 的 SELECT 策略补上个人清除游标（此前直接查表能看到自己已清除的私聊历史）。同时新增 `supabase/templates/course-catalog-import.sql`（数据只写、不建表不改权限的直连兜底导入模板，配套 `docs/runbooks/seed-courses.md` 新增小节）、`supabase/preflight/permission-hardening-check.sql`（只读复查脚本），并修正了 `docs/runbooks/new-supabase-project.md` / `platform-admin.md` 里"SQL Editor 不按事务执行"被当成 PostgreSQL 通用行为的说法——已用 `supabase db query --linked` 直连做过对照实验，`begin/commit` 在直连场景下正常生效，只是 Studio 网页版 SQL Editor 这个工具不会把粘贴内容当一个事务跑。
  - 本次同时诊断了一条 SQL Editor"建了个叫 `the` 的表、未开 RLS"的警告：核实是纯 `INSERT ... ON CONFLICT` 语句，Studio 的检测把课程简介英文原文里的"…into the…"误判成了 `SELECT INTO 新表`，不是真的建表；应用前后都用 `to_regclass('public.the')` 确认过不存在这张表。
  - **应用前的本地验证**：完整迁移链测试通过（74 个测试文件、448 项测试）及构建、lint、类型检查依次通过。
  - **应用方式与结果**：经 MCP `apply_migration`（等同直连执行，非 Studio 网页版 SQL Editor）依次应用 `202609140001`、`202609150001`，均成功；应用后用 `permission-hardening-check.sql` 复核：两张限流表 RLS 为 `true`，11 个触发器函数均不再对 `anon`/`authenticated` 开放执行权，`messages` 只剩 `authenticated` 的 `select`，`messages_select_direct_member` 策略已带清除游标条件，`messages_insert_active_course_member` 策略已不存在，遗留空课程会话为 0。官方 security advisor 复查：`anon` 可执行的 `SECURITY DEFINER` 函数从 8 个降到 1 个（只剩登录前必需的 `enabled_school_id_for_email_domain`）。迁移历史表里这两条的 `version` 已从 `apply_migration` 自动生成的时间戳（`20260915051335`/`20260915051431`）改回和仓库文件名一致的 `202609140001`/`202609150001`，避免以后 `db push` 误判成未应用；这次改动本身多留了一条 `20260915051655`/`reconcile_migration_history_versions` 记账行，不对应仓库里的迁移文件，下次核对迁移历史时留意。
  - **物化 uw-madison 课表**：应用后调用 `materialize_catalog_courses('uw-madison')`，结果 `2026-fall` 学期新建 3,900 门、已存在 24 门、不合规 0 门——此前绕过 `/admin` 直接导入 `course_catalog` 的那 3,924 行现在都已经是当前学期学生可以搜到、加入的课程；umich 的 `course_catalog` 目前是 0 行，没有需要物化的数据。
  - **没有做的事，且这次没能补上**：应用迁移前尝试导出全表数据做备份（延续 9/12 的做法），但对 `member_accounts`/`profiles`/`messages` 这类含真实邮箱和消息正文的表做批量导出被会话自身的权限分类器拦下（PII 处理），没有强行绕过。改为先只读核对了这次迁移实际会删除的数据范围（上面提到的 23 行空会话，不含个人信息），确认残余风险很低后才应用。**生产仍然没有平台级备份**，建议尽快由能拿到数据库连接串的人手工跑一次 `supabase db dump --linked -f backup.sql`（或等价的 `pg_dump`），这次没有生成新的全量备份文件。
- 生产消息清理调度保持未启用；本次没有删除生产消息、测试身份或其他数据库数据。
- `src/types/database.ts` 已从迁移后的生产库重新生成（2026-09-15，`202609140001`/`202609150001` 应用之后），与本地完整迁移链的表、函数集合一致；`create_conversation_for_course` 已从中移除，新增 `direct_message_clear_position`。
- 网站启动和按钮响应慢的问题此前仅做初步诊断，尚未实施页面性能优化；本次合并不代表该问题解决。
- 分支保护、Code Owners 强制审核与协作者后台权限仍需按实际设置核实；试点学校、定位与双语方案待决定。

2026-09-12 在 `codex/admin-school-testing` 上实际运行：73 个测试文件、444 项测试及构建、lint、类型检查依次通过。PR #24 整合的验证范围见[整合交接](handoffs/pr24-integration.md)，跨校测试见[跨校测试交接](handoffs/admin-school-testing.md)。历史交接里的测试数字和线上状态仅代表当时。

## 下一步（2026-10-04 列出，按建议顺序）

1. ~~**PWA 真机验收**~~：2026-11-22 作废，PWA 不再作为手机端渠道（[ADR-0013](adr/0013-drop-pwa-mobile-channel.md)）。
2. **Figma 界面登录后走查**：用真实验证码把各页点一遍（两栏「消息与好友」、深色模式、课程群聊回车发送）。「最后一条消息预览与时间」需要新增数据库函数，并遵守清除历史与拉黑规则，涉及权限，先出方案再做。
3. **启用网页推送**：按[启用手册](runbooks/web-push.md)——迁移 `202610040001` 已于 11-03 应用并登记、类型无需改；剩下本机生成 VAPID 密钥；在 Vercel 配 `VAPID_PUBLIC_KEY`、`VAPID_PRIVATE_KEY`、`VAPID_SUBJECT`、`SUPABASE_SERVICE_ROLE_KEY`；`npx vercel deploy --prod`；用已添加到主屏幕的 iPhone 与 Android 验收。课程群聊推送、静音与「提到我」另行设计。**2026-11-22 起优先级降低**：放弃 PWA 后，这项只对电脑浏览器有用，手机通知走原生 App 的 APNs；要不要还启用，另行决定。
4. **原生 App 走 React Native + Expo（优先 iOS，丹尼的[适配约定](handoffs/app-adaptation-review.md)）**：界面用原生组件重写，后端（Supabase 账号、RPC、RLS）复用，**不是套壳**，之前的 Capacitor 套壳计划作废；~~PWA 保留为网页与 Android 的渠道~~（2026-11-22 放弃 PWA，手机端只做原生 App，见 [ADR-0013](adr/0013-drop-pwa-mobile-channel.md)）。网页端要做的是把认证服务的复用口子补齐（见评审文档的差距清单，改认证公共服务前先和丹尼对齐范围）。iOS 构建需要 Mac 与 Apple 开发者账号（99 美元/年）；**账号永久注销是 App Store 的硬要求**，后端已随 PR #58 合并，迁移 11-03 已上生产；「HTTP API 还是直连 Supabase SDK」尚未定案。
5. **加 GitHub CI**：目前 PR 只有 Vercel 预览检查，`npm test`、`lint`、`typecheck` 全靠本地跑；建议加一个工作流，并按需开启分支保护与 Code Owners 强制审核。
6. **此前遗留**（仍然有效）：测试组冒烟；重置搬迁时暴露的两个数据库密码；旧 Supabase 项目的保留与删除时点；`member_accounts` 等三张表的表级授权收紧；生产平台备份（11-03 另有一份本地 dump，见顶部）；`get_member_context` 检查 `session_id`（加封号或强制下线时）。
7. **清理**：已合并的本地与远程旧分支；`git stash list` 里残留的一条暂存。

## 日后再谈

以下事项 2026-10-27 主开发者决定暂缓，不在当前排期内；重新启动前先核对分支与 main 的差异。

- **丹尼的课程截图识别**（`feature/issue-50-course-image-recognition`，Issues #50–54，未开 PR）：先开 PR 并由另一位协作者审核；`SUPABASE_SERVICE_ROLE_KEY` 的读取位置统一到 `src/lib/server-env.ts`（他放在 `src/lib/env.ts`），与推送共用；确认学生选课截图发给 Google 的隐私说明；#54（真实截图基准与发布保护，`needs-info`）缺样本；发布顺序是先应用迁移 `202609300001`、再配 `GOOGLE_CLOUD_VISION_API_KEY`、最后发前端。

## 如何更新

交付、待办完成或环境核实后，只更新这里对应的状态、日期与证据。稳定规则放 `CONTEXT.md` / ADR，操作步骤放 runbook，当时的实现与验证保留在 handoff。
