# App Store 审核账号

Apple 审核员必须能登录才能审 App（App Review Guidelines 2.1：需要登录的 App 要提供可用的演示账号）。CourseMate 只允许受支持学校的邮箱登录，首次登录必须收验证码，审核员做不到。本手册用**一个由我们自己收信的学校邮箱别名**建一个专用账号，再给它设密码，审核员用"邮箱 + 密码"登录。**不改代码、不改登录规则。**

## 为什么这样做可行

- 学校邮箱的 `+` 别名（例如 `uniqname+appreview@umich.edu`）能通过准入：网页和数据库只按 `@` 后面的域名判断学校（`src/features/auth/email-otp-service.ts`、`src/features/auth/school-email.ts`，测试见 `email-otp-service.test.ts` 里的 `Student.Name+Course@wisc.edu`）。
- Supabase 把别名当成一个**独立账号**，所以它和你自己的账号互不影响；验证码仍然发到你本人的收件箱。
- 密码登录规则见 [ADR-0011](../adr/0011-password-sign-in-with-monthly-email-reverification.md)：首次登录和设密码都要验证码，**之后每 30 天要用验证码登录一次**。审核员只用密码，所以每次提交审核前，由我们先用验证码登录一次，把 30 天重新算起。

> 2026-11-28 生产库开放的学校：`msu.edu`、`umich.edu`、`wisc.edu`（只认完全相同的域名，`xxx.umich.edu` 这类子域名不算）。

## 一、建账号（第一次，约 10 分钟）

1. **先确认你的学校邮箱收得到 `+` 别名。** UMich（Google）默认支持；MSU、UW–Madison（Microsoft 365）通常也支持，但学校可以关掉这个功能。直接试：在登录页输入 `你的名字+appreview@学校域名` 请求验证码，看收件箱里有没有。收不到就说明学校没开 `+` 别名，回到 [STATUS](../STATUS.md) 记一笔，再讨论别的方案（例如给这个账号在数据库里开例外，这会改登录规则，要另走 ADR）。
2. 用这个别名和验证码登录，完成新用户引导：
   - 显示名用 `App Review`（不要写真实姓名）；
   - 专业随便填一个常见的；
   - 加两三门当前学期的课程，让审核员进去就能看到课程群。
3. 在 **设置 → 密码** 设置密码：至少 8 个字符，用随机生成的长密码，只存在团队的密码管理器里（不要写进仓库、聊天记录或 Issue）。
4. **再建一个"同学"账号**（例如 `你的名字+appreview2@学校域名`），同样完成引导、加入至少一门相同的课程，然后和审核账号互加好友，并互发一两条私信。这样审核员一登录就能看到私信、好友和课程群，也能直接试举报和屏蔽。这个账号不需要设密码，不提供给 Apple。
5. **两个账号都不要设成管理员**（`platform_roles` 里不能有它们）。审核员只应该看到普通成员能看到的东西。

## 二、填 App Store Connect

在 App Store Connect 里打开 App **CourseMate: Chat**（这是提交审核用的 App 名称），在版本页的 **App Review Information → Sign-in required** 里填：

- **User name**：审核账号的完整邮箱（带 `+appreview`）
- **Password**：上面设的密码
- **Notes**（可以直接用下面这段英文，按实际情况改括号里的内容）：

```text
CourseMate: Chat is limited to students of supported universities, so sign-up requires a school email
and a one-time code. Please use the demo account above and choose "Sign in with password" on the
login screen. This account has never been an admin and only sees member features.

To review user-generated content safeguards:
- Report: long-press (or open the menu on) any message in a private chat or course group, then "Report".
- Block: open the other member's profile ("App Review Peer"), then "Block".
- Content filter: messages, friend requests and profile names containing blocked terms are rejected when sent.
- Delete account: Settings > Delete account (this permanently deletes the demo account; we will recreate it).

Support: https://course-mate-three.vercel.app/support
Privacy policy: https://course-mate-three.vercel.app/privacy
Contact: coursemate89@gmail.com
```

> Notes 里写的入口名称（"Sign in with password"、长按举报、设置里的注销）要和 App 当时的界面一致；提交前让 App 端负责人核对一遍。

## 三、每次提交审核前（每次都做，约 3 分钟）

1. **用验证码登录一次审核账号**（网页或 App 都行），把 30 天重新算起。App 审核一般一两天，30 天足够；但如果被拒后过了很久才重新提交，要再做一遍。
2. 退出，再用"邮箱 + 密码"登录一次，确认能直接进入首页（没有被要求重新输验证码）。
3. 确认审核账号仍在课程里、能看到和"同学"账号的私信；课程群和私信里没有残留的测试脏话或不该给审核员看的内容。
4. 确认两个账号都没有被停用：在 SQL Editor 运行 `select * from public.member_suspensions where user_id in ('<审核账号 user_id>', '<同学账号 user_id>');`，应该没有结果。被误停用时按[举报处理手册](report-handling.md)解除。

## 四、审核员注销了账号之后

审核员可能会试"注销账号"，这会永久删除审核账号（同学账号不受影响）。下次提交前按第一部分重新建一遍：别名邮箱可以重新注册，记得重新设密码、加课程、和同学账号加好友，并更新 App Store Connect 里的密码。

## 边界与注意

- `+` 别名意味着一个学生理论上能注册多个账号。这是现有准入方式本来就有的情况，不是这个审核账号带来的；如果以后要限制，属于准入规则的改动，另行讨论。
- 审核账号是真实学校里的普通成员，审核员能在课程群里看到同校真实成员的显示名和消息，与普通成员看到的一样。不要用它在真实成员的群里发测试消息。
- 密码泄露时：用验证码登录后在设置里改密码（会登出其他设备），并同步更新 App Store Connect。
