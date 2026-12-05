# CourseMate iOS

React Native + Expo 客户端。通过 CourseMate 移动 HTTP API 提供学校邮箱登录、课程、好友、群聊和私信，并接入资料编辑、设置、账号停用、注销和举报。

## 本地检查

在仓库的 `apps/ios` 目录执行客户端命令。使用 Node.js 24，EAS 也使用 Node.js 24。`npm ci` 安装锁定依赖，`npm test` 执行客户端契约和会话测试，`npm run build` 导出 iOS 代码包，`npm run lint` 和 `npm run typecheck` 执行静态检查。

## 配置环境

复制 `.env.example` 为 `.env.local`。`EXPO_PUBLIC_COURSEMATE_API_ORIGIN` 填手机可以访问的隔离 CourseMate 后端 HTTPS origin，例如 `https://test.example.edu`。路径 `/api/mobile/v1` 由 App 自动附加。先核对该后端实际接 CourseMate-test，再发送验证码。无需把 Supabase 管理密钥或 OTP 签名秘密放进客户端。

`development` 用本地 Metro，`preview` 生成自带 JavaScript 包的内部分发构建，`production` 用生产域名和独立包标识。按环境设置 Expo 变量，Keychain 记录也按环境和 API origin 隔离。

## 首次签名内测

客户端已绑定团队的 `@coursemate89s-team/coursemate-ios` 项目。由 remaker 负责确认 Apple 签名团队和内测包标识 `com.coursemate.ios.development`，然后登记测试 iPhone。在 EAS 的 `preview` 环境配置手机可访问的 CourseMate-test HTTPS 地址 `EXPO_PUBLIC_COURSEMATE_API_ORIGIN`。测试库验证课程群举报迁移后，也在同一环境设置 `EXPO_PUBLIC_COURSEMATE_COURSE_REPORTS=true`。

从已审查并提交的 Git 版本开始构建。EAS 的归档使用已提交文件，改动版本后要先审查并提交再构建。

```sh
cd apps/ios
npm ci
npx eas-cli login
npx eas-cli device:create
npx eas-cli build --platform ios --profile preview
```

构建完成后，在已登记的 iPhone 上打开 EAS 安装链接，并按下方清单记录真机结果。要用 Metro 调试，从同一目录构建 `development` 并运行 `npm start`。Apple 凭据只在受控的签名环境配置，签名私钥和证书配置文件不提交到仓库。 [Expo 内部分发指南](https://docs.expo.dev/build/internal-distribution/)

## Ticket 11 真机验收

- [ ] 在隔离后端用受控学校邮箱发码、验码，首次登录先补资料。保存后由服务端重新确认准入。
- [ ] 验证已有密码登录以及要求重新验邮箱时的提示。关闭 App 重开，确认会话恢复。
- [ ] 测试断网或暂时服务故障。恢复网络后重试，检查会话未被误清除。
- [ ] 验证退出后无法返回受保护界面，另一台设备继续登录。退出请求在网络故障后重试，期间重开也保持锁定。

记录构建版本、测试环境、iOS 版本、用例结果及问题。登录凭据、邮箱验证码和会话令牌不进入记录。

## Tickets 12–14 真机验收

- [ ] 当前课表、归档和搜索分别走学校与学期权限。两名受控成员中一人加课、进入群聊，再退课并验证群聊失去访问权限。
- [ ] 两名成员走完找人、申请、接收和回绝或接受。检查备注、屏蔽及其解除、拉黑与解除、删除；拉黑期间仍可检查历史但不能发送。
- [ ] 在课程群和私聊各发送一条消息，验证历史分页、断线重连和同一发送意图重试。清除私聊后复测已读和历史重新加载。
- [ ] 在测试后端部署内容过滤变更并启用词表后，验证 HTTP 422 提示与保留草稿，确认修改正文后能够发送。

聊天室开启时通过 HTTP 补拉且按已加载区间定期对账，离开会话后的正文由服务器重新获取。阶段验收需记录双方实际版本、测试账号的角色及结果。

## 首次内测网页功能对齐

- [ ] 从「我的」编辑已存在的资料并验证同步；从「设置」打开三个公开链接，用学校邮箱验证码更换密码，检查当前会话恢复和其他设备的重新登录提示。
- [ ] 用受控账号验证停用登录、业务接口触发停用、申诉、退出和永久注销。模拟注销后断开连接并重启，用原回执确认结果。
- [ ] 在测试库应用课程群举报迁移后，为该构建设置 `EXPO_PUBLIC_COURSEMATE_COURSE_REPORTS=true`。分别举报资料、收到的好友申请、私聊消息和课程群消息，复测重复与无权目标。

临时注销回执保存在 iOS Keychain。持久加密离线数据库与 APNs 推送安排在后续版本。
