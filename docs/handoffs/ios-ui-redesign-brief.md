# iOS App 界面重做说明（给前端组的起点）

> 写于 2026-12-03。对象：lostowl、kunkun（前端）和 Danny（App 作者）。
> 本文只是设计说明，**不改任何代码**。依据：`main` 上的网站代码（截至 PR #78）和 `origin/feature/coursemate-ios-preview` 分支上的 App（截至 `ee23e82`，即 2026-12-02 TestFlight 那一版）。
> 两边代码以后会变；动手前先对一下本文引用的文件是否还在，数值以网站当时的代码为准。

## 1. 一句话目标

App 现在每一页都是「标题 + 一列紫色按钮 + 文字」（`apps/ios/src/ui.tsx` 里只有 `Screen` / `Action` / `Field` / `Notice` 四个组件）。目标是让 App **看起来、用起来都像网站的手机版**：底部四个标签、课程色、彩色方形头像、带尾巴的聊天气泡、列表行代替按钮。

数据接口、登录、会话恢复、举报、拉黑这些逻辑**不用动**，只换展示层。

## 2. 先看懂网站手机版长什么样

网站在宽度 < 768px 时就是一个手机 App 的样子，App 照这个做即可。

```
┌──────────────────────────────┐
│ 顶部标题栏 48px（白底，下边框）  │
├──────────────────────────────┤
│                              │
│     内容区（浅灰底，可滚动）      │
│                              │
├──────────────────────────────┤
│ 📅课表   💬消息   👤我   ⚙设置  │ ← 底栏 56px + 安全区
└──────────────────────────────┘
```

- 外壳：`src/features/shell/components/app-shell.tsx`
- 手机底栏：`src/features/shell/components/mobile-tab-bar.tsx`
- 桌面左侧栏（App 不需要，但课程色的来源在这里）：`src/features/shell/components/app-rail.tsx`
- 颜色变量：`src/app/globals.css`
- 头像、气泡、时间分隔：`src/components/ui/chat.tsx`

## 3. 页面对照表

| 底栏标签 | 网站路由（文件） | 网站内容 | App 现在的位置 | App 改成 |
| --- | --- | --- | --- | --- |
| 课表 | `/dashboard`（`src/app/(member)/dashboard/page.tsx`） | 顶部学校 + 邮箱；搜课框；「本学期课程」课程卡片；「往期课程」只读 | `student/Courses.tsx` 的 `Courses`（课程是一串按钮，归档要点按钮切换） | 课表标签首页 |
| 课表 → 课程群 | `/courses/[courseId]`（`src/app/(member)/courses/[courseId]/page.tsx`） | 标题栏（课号 + 课名 + 已归档标记 + 成员 + 退出课程）；群聊；成员抽屉 | `Courses.tsx` 的 `Details`（中间页）→ `Chat.tsx` | 点课程卡直接进群聊；未加入的课先显示加入页 |
| 消息 | `/friends`（`src/app/(member)/(inbox)/friends/page.tsx` + `src/features/friends/components/inbox-list.tsx`） | 顶部两个分段「消息 / 好友」；搜索框 + 「+」加好友；会话列表 | `student/Inbox.tsx`（私信）和 `student/Friends.tsx`（好友）是两个分开的标签 | 合成一个「消息」标签，内部两个分段 |
| 消息 → 私聊 | `/messages/[conversationId]`（`src/features/messages/components/chat-workspace.tsx`） | 聊天页，和课程群同一套气泡 | `Chat.tsx` | 与课程群共用新的聊天组件 |
| 消息 → 好友分段 | `/friends/requests`、`/friends/filtered`、`/friends/[memberId]`、`/friends/search`、`/friends/add` | 「新的朋友」「屏蔽与拉黑」两个入口行 + 我的好友列表；好友详情；找同学；发申请 | `Friends.tsx` 里五个按钮切换（好友 / 已屏蔽 / 好友申请 / 已拉黑 / 找同学） | 入口行 + 列表，点进去是二级页 |
| 我 | `/profile`（`src/app/(member)/profile/page.tsx`） | 头像卡（64px 头像 + 名字 + 邮箱）；「个人信息」表单 | `auth/Account.tsx` 的 `MyProfile`（从「我的」按钮进入） | 底栏「我」 |
| 设置 | `/settings`（`src/app/(member)/settings/page.tsx`） | 密码卡；显示偏好（主题）；推送；帮助与政策三行；退出登录；注销账号 | `Account.tsx` 的 `AccountSettings`、`PasswordSettings`、`AccountDeletion`（从「我的」再点「设置」进入） | 底栏「设置」，与「我」并列（网站 12-02 刚这样改） |
| —（登录前） | `/login`、`/onboarding/profile` | 居中卡片 | `auth/SignIn.tsx`、`App.tsx` 里的 `Screen` | 保留居中卡片样式，只换颜色和字号 |

网站上有、App 不需要的：桌面左侧栏、PWA 安装卡（`InstallCard`）、延迟读数开关（`LatencyToggle`）、管理后台入口。

## 4. 导航

### 4.1 结构

```
Tab 课表   ── 课表首页 ──> 课程群聊 ──> 成员列表（抽屉或新页）
Tab 消息   ── 会话 / 好友 ──> 私聊
                         ──> 新的朋友、屏蔽与拉黑、好友详情、找同学
Tab 我     ── 我的资料
Tab 设置   ── 设置 ──> 密码管理、永久注销账号
```

- 底栏四项，顺序和文字与网站一致：**课表 / 消息 / 我 / 设置**。
- 进入二级页（群聊、私聊、好友详情、密码等）时**隐藏底栏**，标题栏左侧放返回箭头。网站手机版私聊页同样只显示一栏，返回回到列表（`inbox-shell.tsx`）。
- 「消息」标签上显示私聊未读角标（数据：`chat-api.ts` 的 `unread()`，网站用的是同一个数）。

### 4.2 实现方式（需要 Danny 拍板）

App 现在没有导航库，`Workspace.tsx` 用 `useState` 切页面。两个选择：

| 方案 | 好处 | 代价 |
| --- | --- | --- |
| **A（推荐）**：`@react-navigation/native` + `@react-navigation/bottom-tabs` + `@react-navigation/native-stack` | iOS 原生的返回手势和转场；底栏现成；现有组件基本能直接当页面用 | 新增 3 个依赖（加 `react-native-screens`）；需要重新 EAS 构建 |
| B：继续手写状态切换，只自己画一个底栏 | 不加依赖 | 没有右滑返回；页面栈要自己维护，越改越乱 |

`expo-router` 也行，但要把文件结构改成按路由放，改动面最大，现阶段不建议。

选 A 时的底栏配置示意：

```tsx
<Tab.Navigator
  screenOptions={{
    headerShown: false,
    tabBarActiveTintColor: c.brand,
    tabBarInactiveTintColor: c.muted,
    tabBarStyle: { backgroundColor: c.bar, borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth },
    tabBarLabelStyle: { fontSize: 11 },
  }}
>
  <Tab.Screen name="Dashboard" options={{ title: '课表', tabBarIcon: ({ color }) => <CalendarDays color={color} size={22} strokeWidth={1.75} /> }} component={DashboardStack} />
  <Tab.Screen name="Messages" options={{ title: '消息', tabBarBadge: unread > 0 ? formatBadge(unread) : undefined, tabBarBadgeStyle: { backgroundColor: c.badge, fontSize: 10 } }} ... />
  <Tab.Screen name="Profile" options={{ title: '我' }} ... />
  <Tab.Screen name="Settings" options={{ title: '设置' }} ... />
</Tab.Navigator>
```

`formatBadge`：超过 99 显示 `99+`（网站 `src/features/shell/navigation.ts`）。

### 4.3 图标

网站用 `lucide-react`。App 建议用 **`lucide-react-native`**（依赖 `react-native-svg`），图标名一一对应，两边长得一样。不想加依赖的话可以用 Expo 自带的 `@expo/vector-icons`（Feather 图标集和 Lucide 最像）。

网站用到的图标：底栏 `CalendarDays` / `MessageSquare` / `User` / `Settings`；返回 `ChevronLeft`；列表箭头 `ChevronRight`；成员 `Users`；进群 `MessageCircle`；搜索 `Search`；加好友 `Plus`、`UserPlus`；屏蔽 `ShieldOff`；退出 `LogOut`。尺寸统一：底栏 22，标题栏按钮 18，行内小图标 12–16；线宽统一 1.75。

## 5. 颜色

### 5.1 色板（照抄 `src/app/globals.css`）

App 现在的颜色（`#4338CA`、`#F4F5FA`、`#20203A` 等）都是自己定的，**全部换成下面这套**。

| token | 用途 | 浅色 | 深色 |
| --- | --- | --- | --- |
| `brand` | 主按钮、选中的底栏、自己的气泡 | `#4f46e5` | 同左 |
| `brandHover` | 主按钮按下 | `#4338ca` | 同左 |
| `brandSoft` | 浅紫底（入口行图标底、空状态提示框） | `#eef2ff` | `rgba(79,70,229,0.18)` |
| `bg`（canvas） | 页面底色 | `#f8f9fb` | `#16171a` |
| `panel` | 次级底色（搜课区、选中行、骨架屏） | `#f3f4f6` | `#1c1d21` |
| `card` | 卡片、标题栏 | `#ffffff` | `#232428` |
| `border` | 所有边框和分隔线 | `#e5e7eb` | `#33353b` |
| `text`（ink） | 正文 | `#111827` | `#f3f4f6` |
| `muted` | 次要文字、未选中图标 | `#6b7280` | `#9ca3af` |
| `accent` / `accentSoft` | 「进入群聊」「添加好友」等小链接按钮 | `#2563eb` / `#dbeafe` | `#4c8df6` / `rgba(76,141,246,0.16)` |
| `success` / `successSoft` | 「已加入」 | `#059669` / `#d1fae5` | `#34d399` / `rgba(52,211,153,0.14)` |
| `warn` / `warnSoft` | 「已归档」、数据暂不可用 | `#b45309` / `#fffbeb` | `#fbbf24` / `rgba(251,191,36,0.12)` |
| `chatBg` | 聊天区底色 | `#f8f9fb` | `#16171a` |
| `bubbleMe` | 自己的气泡 | `#4f46e5` | 同左 |
| `bubbleOther` | 别人的气泡 | `#ffffff` | `#232428` |
| `chatMeta` | 气泡上的昵称、时间分隔 | `#9ca3af` | `#7a7f8a` |
| `bar` | 底栏、输入栏 | `#ffffff` | `#1c1d21` |
| `badge` | 未读角标、危险操作文字（退出课程、退出登录） | `#ef4444` | 同左 |
| `online` | 在线点（暂未用） | `#22c55e` | 同左 |

### 5.2 课程色（8 色循环）

| index | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 色值 | `#6366f1` | `#38bdf8` | `#34d399` | `#fbbf24` | `#fb7185` | `#a78bfa` | `#2dd4bf` | `#fb923c` |

深浅色模式下课程色不变。两种用法：

1. **课程色**：本学期已加入课程按显示顺序取 `course[index % 8]`。网站按课号排序（`src/features/courses/queries.ts`），App 的课程接口也按课号排序（`src/features/courses/mobile-api.ts`），所以同一个人两边颜色一致。分页加载时 index 要接着前一页往下数，不要每页从 0 开始。往期课程统一用 `muted` 灰色。
2. **头像色**：按用户 ID 算哈希取色，同一个人在任何地方都是同一种颜色。必须和网站算法一致（`src/components/ui/chat.tsx` 的 `avatarColorFor`），直接搬过去：

```ts
export function avatarColorFor(id: string | null, c: Colors): string {
  if (!id) return c.muted;
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return COURSE_COLORS[Math.abs(hash) % 8];
}
```

### 5.3 建议的 `theme.ts`

```ts
// apps/ios/src/theme.ts
import { useColorScheme } from 'react-native';

export const COURSE_COLORS = ['#6366f1', '#38bdf8', '#34d399', '#fbbf24', '#fb7185', '#a78bfa', '#2dd4bf', '#fb923c'] as const;

const light = {
  brand: '#4f46e5', brandHover: '#4338ca', brandSoft: '#eef2ff',
  bg: '#f8f9fb', panel: '#f3f4f6', card: '#ffffff', border: '#e5e7eb',
  text: '#111827', muted: '#6b7280',
  accent: '#2563eb', accentSoft: '#dbeafe',
  success: '#059669', successSoft: '#d1fae5',
  warn: '#b45309', warnSoft: '#fffbeb',
  chatBg: '#f8f9fb', bubbleMe: '#4f46e5', bubbleOther: '#ffffff', chatMeta: '#9ca3af',
  bar: '#ffffff', badge: '#ef4444', online: '#22c55e',
};
const dark: typeof light = {
  ...light,
  brandSoft: 'rgba(79,70,229,0.18)',
  bg: '#16171a', panel: '#1c1d21', card: '#232428', border: '#33353b',
  text: '#f3f4f6', muted: '#9ca3af',
  accent: '#4c8df6', accentSoft: 'rgba(76,141,246,0.16)',
  success: '#34d399', successSoft: 'rgba(52,211,153,0.14)',
  warn: '#fbbf24', warnSoft: 'rgba(251,191,36,0.12)',
  chatBg: '#16171a', bubbleOther: '#232428', chatMeta: '#7a7f8a', bar: '#1c1d21',
};
export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}
```

- 网站上半透明的底色（例如错误提示的 `bg-badge/10`，即 `badge` 色 10% 透明度）在 RN 里写成 8 位十六进制：`#ef44441a`（10%）、`#ef44444d`（30%）。
- **深色模式**：App 的 `app.config.ts` 现在写死 `userInterfaceStyle: 'light'`，`App.tsx` 里 `<StatusBar style="dark" />`。要跟随系统，需要改成 `'automatic'`、StatusBar 用 `style="auto"`，并重新构建。建议第一轮先只做浅色但**所有颜色都从 `useColors()` 取**，第二轮再打开深色；网站设置页的「浅色 / 深色 / 跟随系统」三选一可以等深色做完再加。

## 6. 字体

- 网站用 Inter（英文）+ 苹方（中文）。App **不加载 Inter，直接用 iOS 系统字体**（英文 SF Pro、中文苹方）。在 iPhone 上中文本来就是苹方，两边看起来几乎一样，还省掉字体加载。
- 字号表（网站 Tailwind 类 → RN 数值；`lineHeight` 照抄）：

| 用途 | 网站 | RN `fontSize` / `lineHeight` / `fontWeight` |
| --- | --- | --- |
| 页面大标题（「我的」「设置」） | `text-lg font-bold` | 18 / 28 / `'700'` |
| 标题栏标题（课程群、私聊） | `text-sm font-semibold` | 14 / 20 / `'600'` |
| 分区标题（「本学期课程」） | `text-base font-semibold` | 16 / 24 / `'600'` |
| 课程卡课号 | `text-base font-bold` | 16 / 24 / `'700'`，颜色 = 课程色 |
| 正文、列表行名字 | `text-sm` / `font-medium` | 14 / 20 / `'400'` 或 `'500'` |
| 聊天气泡正文 | `text-[15px] leading-[22px]` | 15 / 22 |
| 会话列表副标题 | `text-[13px]` | 13 / 18 |
| 次要说明、时间、徽标 | `text-xs` | 12 / 16 |
| 底栏文字 | `text-[11px]` | 11 / 11 |
| 未读角标数字 | `text-[10px] font-bold` | 10 / 10 / `'700'` |
| 输入框 | 手机端统一 16px | 16 |

App 现在的标题是 27/800、按钮 16/700，明显比网站重。按上表降下来。

## 7. 间距与圆角

Tailwind 一格 = 4px，App 直接用这些数：

| 网站 | 数值 | 用在 |
| --- | --- | --- |
| `px-4` | 16 | 页面左右边距、列表行左右内边距 |
| `py-5` | 20 | 页面内容区上下 |
| `space-y-3` / `gap-3` | 12 | 卡片之间、头像与文字之间 |
| `space-y-6` | 24 | 分区之间（本学期 / 往期） |
| `p-3.5` | 14 | 课程卡内边距 |
| `p-4` | 16 | 设置卡、资料卡内边距 |
| `py-2.5` | 10 | 列表行上下（行高约 64，头像 44） |
| `h-12` | 48 | 标题栏高度、退出登录按钮高度 |
| `h-14` | 56 | 底栏高度（再加底部安全区） |

| 圆角 | 数值 | 用在 |
| --- | --- | --- |
| `rounded-md` | 6 | **头像**（是圆角方形，不是圆形）、气泡 |
| `rounded-lg` | 8 | 输入框、小按钮、入口行的图标底 |
| `rounded-xl` | 12 | 卡片、提示框、大按钮 |
| `rounded-full` | 9999 | 胶囊小按钮（「进入群聊」）、徽标、未读角标 |

边框统一 `StyleSheet.hairlineWidth`（Retina 上约 0.5px，比网站的 1px 更像原生；觉得太淡就用 1）。网站卡片**没有阴影**，App 也不要加。

## 8. 组件规格

建议在 `apps/ios/src/components/` 下新建，替换 `ui.tsx` 里的 `Action` 列表写法。`Field`、`Notice`、`Loading` 可保留，只换颜色和字号。

### 8.1 `Avatar`（圆角方形彩色头像）

- 尺寸：聊天 36、会话列表 44、成员列表 28、「我」页 64。
- 圆角 6；底色 `avatarColorFor(userId)`；白字粗体，显示名字第一个字（`Array.from(name.trim())[0] ?? '?'`，这样 emoji 和中文都不会切坏），字号 `Math.round(size * 0.38)`。

```tsx
export function Avatar({ id, name, size = 36 }: { id: string | null; name: string; size?: number }) {
  const c = useColors();
  return (
    <View accessible={false} style={{ width: size, height: size, borderRadius: 6, backgroundColor: avatarColorFor(id, c), alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '700', fontSize: Math.round(size * 0.38) }}>{Array.from(name.trim())[0] ?? '?'}</Text>
    </View>
  );
}
```

### 8.2 `ChatMessageRow`（聊天气泡）

照 `src/components/ui/chat.tsx` 的 `ChatMessageRow`：

- 一行 = 头像（36）+ 间距 10 + 气泡列。自己的消息整行反向（`flexDirection: 'row-reverse'`），靠右。
- 别人的消息在气泡上方显示昵称：12 号、`'500'`、`chatMeta` 色，单行截断，下边距 2。自己的不显示昵称（App 现在显示「我」，去掉）。
- 气泡：`maxWidth: '75%'`，内边距左右 12 上下 8，正文 15/22。
  - 自己：`bubbleMe` 底、白字，圆角 `{ borderRadius: 6, borderBottomRightRadius: 2 }`（右下角是「小尾巴」）。
  - 别人：`bubbleOther` 底、`text` 字、1px `border` 边框，`borderBottomLeftRadius: 2`。
- 每条消息不再单独显示时间。改为**时间分隔**：与上一条间隔超过 5 分钟（或是第一条）时，在中间插一行居中的 12 号 `chatMeta` 色时间，上下边距 10 / 6。格式：今天「14:30」、昨天「昨天 14:30」、今年「9月24日 14:30」、更早加年份。`shouldShowTimeDivider` 和 `formatChatTime` 两个函数直接从网站搬，网站有现成测试（`src/components/ui/chat.test.tsx`）。注意 App 的 `FlatList` 是倒序（`inverted`），比较「上一条」时要按时间顺序比。
- 「发送中 / 发送失败 · 重试」放在气泡**下方**，12 号 `chatMeta` 色，失败部分用 `badge` 红。发送中的气泡透明度 0.7。
- **举报**：App 现在每条别人消息下都挂一个「举报消息」按钮，太占地方。改成**长按气泡**弹出 `ActionSheetIOS`（选项：复制、举报、取消），举报接原来的 `openReport`。
- 行间距：上下 2（网站 `py-0.5`）。聊天区左右内边距 16、上下 12，底色 `chatBg`。

### 8.3 聊天输入栏

照 `chat-workspace.tsx` 的 footer：

- 容器：`bar` 底，上边框 `border`，内边距左右 12、上下 10，底部再加安全区。
- 一行：多行输入框（`flex: 1`，`minHeight: 40`，`maxHeight: 160`，圆角 8，`border` 边框，`bg` 底，内边距 12 / 8，字号 16）+ 间距 8 + 发送按钮（高 40，圆角 8，`brand` 底，白字 14/`'500'`，左右 14；不可发送时透明度 0.4）。
- 超过 4000 字时下方提示一行红字；不能发（拉黑、只读、归档）时整个输入栏换成一行灰字说明，和 App 现在的文字一致。

### 8.4 `ScreenHeader`（二级页标题栏）

- 高 48，`card` 底，下边框 `border`，左右内边距 12。
- 左：返回按钮 32×32，圆角 6，`ChevronLeft` 18 号 `muted` 色（触控区用 `hitSlop` 扩到 44×44）。
- 中：标题 14/`'600'` 单行截断；课程群在课号后接课程名（`muted`、常规字重）。
- 右：最多两个文字按钮（高 32，左右 8，12 号），例如课程群的「成员」「退出课程」（后者 `badge` 红）。私聊的「会话选项」收进右上角 `…` 按钮，点了弹 ActionSheet（标为已读、清除我的聊天记录、刷新）。

如果选了导航方案 A，也可以直接用 native-stack 的原生标题栏，但要把高度、字号、颜色调到和上面一致，并关掉大标题（`headerLargeTitle: false`）。

### 8.5 `CourseCard`（课表上的课程卡）

照 `src/features/dashboard/components/course-card.tsx`：

- `card` 底，圆角 12，1px `border` 边框，**左边框 3px 课程色**（`borderLeftWidth: 3, borderLeftColor: color`），内边距 14，卡片间距 12。
- 第一行：课号（16/`'700'`，课程色）+ 学期（12，`muted`）+ 已归档时一个徽标（`warnSoft` 底、`warn` 字、胶囊）。
- 第二行：课名，14 号 `text` 色，最多两行（`numberOfLines={2}`），上边距 4。
- 底行左右分开：左「👥 N 位成员」（12 号 `muted`，`Users` 图标 12）；右胶囊按钮「进入群聊」/归档时「查看记录」（`accentSoft` 底、`accent` 字，12 号 `'500'`，左右 12 上下 4）。
- 整张卡可点，点了直接进群聊。

### 8.6 `ListRow`（会话 / 好友 / 入口行）

照 `inbox-list.tsx`：

- 左右 16、上下 10；头像（会话 44、好友 36）+ 间距 12 + 文字列。
- 名字 14/`'500'` `text`；副标题 13 号 `muted`（被拉黑时用 `badge` 红），都单行截断。
- 未读角标叠在头像右上角（`top: -4, right: -4`）：高 16、最小宽 16、圆角满、`badge` 底、白字 10/`'700'`、左右 4。
- 按下态 `panel` 底色（`Pressable` 的 `pressed`）。行之间 hairline 分隔线。
- 入口行（「新的朋友」「屏蔽与拉黑」）：左边是 36×36、圆角 8、`brandSoft` 底的图标块（图标 16 号 `brand` 色），右边可带角标和 `ChevronRight`。

### 8.7 分段切换（「消息 / 好友」）

- 两个等宽按钮，下边框 `border`；选中项 `text` 色 + 2px `brand` 下划线，未选 `muted`；14/`'500'`，上下 12。
- 「好友」上有待处理申请数时，在文字右侧挂角标。

### 8.8 按钮

| 种类 | 规格 | 用在 |
| --- | --- | --- |
| 主按钮 | `brand` 底、白字 14/`'500'`，高 40（表单里 44），圆角 8，左右 20；禁用透明度 0.4 | 搜索、保存、发送、空状态里的「查看好友」 |
| 胶囊链接按钮 | `accentSoft` 底、`accent` 字 12/`'500'`，圆角满，左右 12 上下 4 | 进入群聊、添加好友、加入课程 |
| 描边按钮 | `card` 底、1px `border`，高 48，圆角 12 | 退出登录（字用 `badge` 红） |
| 文字按钮 | 无底色，12–14 号，`muted` 或 `accent` | 「收起」「清除记录」等次要操作 |

不要再用「一整列全宽紫色按钮」排列内容；**内容用卡片和列表行，按钮只用于动作**。

### 8.9 提示条和空状态

- 错误：`#ef44441a` 底、`#ef44444d` 边框、`badge` 字，圆角 12，内边距 16 / 12，14 号。
- 警告（数据暂不可用）：`warnSoft` 底、`warn` 字，其余同上。
- 空状态（课表没课）：`brandSoft` 底、`brand` 40% 透明边框，居中文字「↑ 在上方搜索你本学期的课程，加入对应的班级群聊」。
- 空状态（没有私信）：居中，标题 15/`'600'`「还没有私信」，说明 14 号 `muted`，下面一个主按钮「查看好友」。
- 加载：网站用灰色闪烁块（`src/components/ui/page-skeleton.tsx`：一块 32 高的标题条 + 几块 80 高的卡片，`panel` 色，圆角 8）。App 第一轮可以继续用 `ActivityIndicator`，但颜色换成 `brand`。

### 8.10 下拉刷新代替「刷新」按钮

App 每页底部都有「刷新课程」「刷新私聊」「刷新列表」按钮，「加载更多」也是按钮。改成：

- 列表用 `FlatList` + `refreshControl={<RefreshControl refreshing={busy} onRefresh={reload} />}`。
- 「加载更多」改为 `onEndReached` 自动加载（`usePage` 已经有 `hasMore` / `more`，直接接上）。
- 聊天页「加载更早消息」同理，滚到顶自动加载。

## 9. 建议的改造顺序

每一步都能单独提 PR、单独上 TestFlight 看效果。

| 步骤 | 内容 | 建议负责 | 依赖 |
| --- | --- | --- | --- |
| 0 | `theme.ts`、`Avatar`、`ListRow`、按钮、提示条；决定导航方案并接好**四个底栏标签**（各页内容暂时还是旧的） | Danny + 一位前端 | 导航方案需 Danny 定 |
| 1 | 聊天页（课程群和私聊共用）：气泡、时间分隔、输入栏、长按举报、标题栏 | 前端 | 0 |
| 2 | 课表：搜课框 + 本学期课程卡 + 往期课程分区；点卡直接进群聊 | 前端 | 0、1 |
| 3 | 消息标签：分段切换、会话列表（头像 + 未读角标）、空状态 | 前端 | 0、1 |
| 4 | 好友分段：入口行、好友列表、好友详情、新的朋友、屏蔽与拉黑、找同学 | 前端 | 3 |
| 5 | 我：头像卡 + 个人信息表单 | 前端 | 0 |
| 6 | 设置：卡片分组、帮助与政策列表、退出登录、注销 | 前端 | 0 |
| 7 | 登录、完善资料、账号停用等登录前页面：换色和字号 | 前端 | 0 |
| 8 | 深色模式：改 `userInterfaceStyle`，补设置页主题选项 | Danny | 全部页面都已从 `useColors()` 取色 |

聊天排在前面，因为它是用户停留最久的页面，也最能体现「像网站」。

## 10. 每页验收要点

通用（每页都查）：

- [ ] 没有写死的颜色值，全部来自 `useColors()` / `COURSE_COLORS`。
- [ ] 字号、圆角、间距与第 6、7 节表格一致。
- [ ] 内容不被刘海和底部横条挡住（安全区）。
- [ ] 所有可点区域至少 44×44（视觉小的按钮用 `hitSlop`）。
- [ ] 打开 iOS「设置 → 辅助功能 → 更大字体」后文字不重叠、不被截断到看不懂。
- [ ] VoiceOver 能读出底栏标签、返回按钮、角标数字。
- [ ] 与网站手机版（浏览器窄窗口或手机打开生产网站）并排对比，布局一致。
- [ ] 原有逻辑不回退：会话恢复、断网提示、拉黑只读、归档只读、举报、`npm test` 通过。

分页：

- **底栏**：四项顺序与文字正确；当前项 `brand` 色；「消息」角标与网站同一账号的数字一致、超 99 显示 `99+`；进入二级页时底栏隐藏。
- **聊天**：自己的气泡在右、紫底白字、右下小尾巴；别人在左、白底带边框、上方有灰色昵称；同一个人在课程群、私聊、成员列表里头像颜色相同，并且和网站上同一个人颜色相同；超过 5 分钟才出现时间分隔，格式正确；长按能举报；键盘弹出时输入栏贴着键盘，最新消息不被挡；归档课程和拉黑对象只显示说明、没有输入框。
- **课表**：课程卡左侧色条颜色与网站上同一账号同一门课一致；往期课程是灰色且标「只读」；没课时显示引导框；搜索结果里已加入的显示「已加入」（`successSoft` 徽标），未加入的显示「加入课程」胶囊按钮；点卡直接进群聊；下拉能刷新。
- **消息**：分段切换正常；会话行有头像和未读角标；搜索框能按名字筛；「+」进入找同学；无会话时显示空状态和「查看好友」按钮。
- **好友**：「新的朋友」有待处理数角标；「屏蔽与拉黑」里能看到 App 原来「已屏蔽」「已拉黑」两组内容；好友详情能发消息、改备注、屏蔽、拉黑、举报（功能和现在一样，只是排版变了）。
- **我**：64px 头像 + 名字 + 邮箱；资料表单保存后名字立即更新。
- **设置**：分组卡片排列与网站顺序一致（密码 → 显示偏好 → 推送 → 帮助与政策 → 退出登录 → 注销）；退出登录是红字描边按钮；注销仍需二次确认。

## 11. 需要后端配合或待定的事

| 事项 | 现状 | 谁 |
| --- | --- | --- |
| 会话列表头像颜色 | 服务端已返回对方的 `memberId`（`src/features/messages/mobile-api.ts`），但 App 的 `chat-api.ts` 的 `summary()` 只取了 `conversationId` / `title` / `unreadCount`。App 端多解析一个字段即可，不用改后端 | Danny |
| 会话列表最后一条消息预览 | 网站会话行第二行有预览，移动端接口没有返回。第一轮可以先不显示副标题 | 想要再提给 redmaker |
| 课程群成员列表 | 网站群聊有成员抽屉（可加好友、发消息）；移动端课程详情接口没有成员列表 | 想要再提给 redmaker |
| 导航库 | 见 4.2 | Danny 定 |
| 图标库 | 见 4.3 | Danny 定 |
| 深色模式时间点 | 见 5.3 | 前端组 + Danny |
