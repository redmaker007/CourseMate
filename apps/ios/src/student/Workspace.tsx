import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { randomUUID } from 'expo-crypto';

import type { Auth } from '../auth/session';
import type { Member, MobileApi } from '../auth/api';
import { AccountDeletion, AccountSettings, EditProfile, MeHome, PasswordSettings } from '../auth/Account';
import { FadeIn } from '../motion';
import { theme } from '../ui';
import { studentRequest } from './api';
import { Chat, type Peer } from './Chat';
import { createChat, type ChatApi, type DirectSummary } from './chat-api';
import { createConversation, type Conversation } from './conversation';
import { courseColor, personColor, shortCourseCode } from './course-style';
import { CourseHome, CoursesHome, type ClassmateActions, type CourseRow, type OpenChat } from './Courses';
import { createCourses } from './courses-api';
import { FriendDetail, FriendsPage, type FriendPage } from './Friends';
import { createFriends } from './friends-api';
import { MessagesHome } from './Inbox';
import { useResume } from './lifecycle';
import { ReportModal } from './ReportModal';
import { createReporting, type ReportReason, type ReportReceipt, type ReportTarget } from './reporting';
import { usePage } from './resource';
import { Shell, type Rail, type Tab } from './Shell';

const reportKey = (target: ReportTarget) => target.type + ':' + target.id;
const courseKey = (item: CourseRow) => item.id;
const directKey = (item: DirectSummary) => item.id;
// 消息层左栏最多放几位最近私聊的好友，完整列表在右侧面板。
const railPeople = 12;
type OpenThread = { id: string; title: string; subtitle?: string; memberId?: string; thread: Conversation };

function useUnread(api: ChatApi) {
  const [counts, setCounts] = useState<Awaited<ReturnType<ChatApi['unread']>> | null>(null);
  const revision = useRef(0);
  const refresh = useCallback(() => {
    const attempt = ++revision.current;
    void api.unread().then(result => { if (attempt === revision.current) setCounts(result); }, () => undefined);
  }, [api]);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) refresh(); });
    return () => { active = false; revision.current += 1; };
  }, [refresh]);
  useResume(refresh);
  return { counts, refresh };
}

export function Workspace({ api, auth, busy, member, threads }: {
  api: MobileApi; auth: Auth; busy: boolean; member: Member; threads: Map<string, Conversation>;
}) {
  const { userId } = member;
  const clients = useMemo(() => {
    const request = studentRequest(api, auth);
    return { courses: createCourses(request), friends: createFriends(request), chat: createChat(request),
      report: createReporting(request) };
  }, [api, auth]);
  const [tab, setTab] = useState<Tab>('courses');
  const [selectedCourse, setSelectedCourse] = useState<{ id: string; scope?: 'current' } | null>(null);
  const courseId = selectedCourse?.id ?? null;
  const [searchFocus, setSearchFocus] = useState(0);
  const [friendPage, setFriendPage] = useState<FriendPage | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [account, setAccount] = useState<'edit' | 'password' | 'delete' | null>(null);
  const [chat, setChat] = useState<OpenThread | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [receipts, setReceipts] = useState<Record<string, ReportReceipt>>({});

  const loadJoined = useCallback((offset: number) => clients.courses.list('current', offset), [clients]);
  const joined = usePage<CourseRow>(loadJoined, courseKey);
  const { reload: reloadJoined } = joined;
  const coursesChanged = useCallback(() => { void reloadJoined(); }, [reloadJoined]);
  const unread = useUnread(clients.chat);
  // 私信列表由外层持有：消息层左栏的好友头像和右侧私信列表共用同一份数据。
  const loadDirect = useCallback((offset: number) => clients.chat.direct('visible', offset), [clients]);
  const direct = usePage<DirectSummary>(loadDirect, directKey);
  const refreshMessages = () => { unread.refresh(); void direct.reload(); };
  const loadPeer = useCallback(async (memberId: string): Promise<Peer> => {
    const friend = await clients.friends.detail(memberId);
    return { displayName: friend.effectiveName, major: friend.major, sharedCourses: friend.sharedCourses };
  }, [clients]);
  const classmateActions: ClassmateActions = {
    invite: (memberId, message) => clients.friends.invite(memberId, message),
    openProfile: setProfileId,
    openInvitations: () => setFriendPage('invitations'),
  };

  const openChat: OpenChat = (id, title, subtitle, memberId) => {
    let thread = threads.get(id);
    if (!thread) {
      thread = createConversation(clients.chat, id, userId, randomUUID);
      threads.set(id, thread);
    }
    setProfileId(null);
    setChat({ id, title, subtitle, memberId, thread });
  };
  const openTab = (next: Tab) => {
    setTab(next);
    setSelectedCourse(null);
  };
  const openCourse = (id: string, scope?: 'current') => setSelectedCourse({ id, scope });
  async function submitReport(target: ReportTarget, reason: ReportReason, details: string) {
    const receipt = await clients.report(target, reason, details);
    setReceipts(current => ({ ...current, [reportKey(target)]: receipt }));
    return receipt;
  }
  const reportModal = reportTarget
    ? <ReportModal target={reportTarget} report={submitReport} priorReceipt={receipts[reportKey(reportTarget)]}
      close={() => setReportTarget(null)} /> : null;
  const withReport = (key: string, view: ReactNode) => <><FadeIn key={key}>{view}</FadeIn>{reportModal}</>;
  const page = (key: string, view: ReactNode) => <FadeIn key={key}>{view}</FadeIn>;

  // 全屏页面：好友资料、聊天、账号二级页、消息二级页。好友资料可以从聊天里打开，所以排在聊天前面。
  if (profileId) return withReport('profile:' + profileId, <FriendDetail key={profileId} id={profileId} api={clients.friends} openChat={openChat}
    openReport={setReportTarget} close={() => setProfileId(null)} />);
  if (chat) return withReport('chat:' + chat.id, <Chat key={chat.id} thread={chat.thread} title={chat.title} subtitle={chat.subtitle} userId={userId}
    openReport={setReportTarget} openProfile={setProfileId} loadPeer={loadPeer}
    close={() => { setChat(null); refreshMessages(); }} />);
  if (account === 'edit') return page('edit', <EditProfile api={api} auth={auth} busy={busy} close={() => setAccount(null)} />);
  if (account === 'password') return page('password', <PasswordSettings api={api} auth={auth} busy={busy} close={() => setAccount(null)} />);
  if (account === 'delete') return page('delete', <AccountDeletion auth={auth} busy={busy} close={() => setAccount(null)} />);
  if (friendPage) return withReport('friends:' + friendPage, <FriendsPage key={friendPage} api={clients.friends} chat={clients.chat} page={friendPage}
    openChat={openChat} openReport={setReportTarget} close={() => { setFriendPage(null); refreshMessages(); }} />);

  const courseIndex = joined.items.findIndex(item => item.id === courseId);
  const content = tab === 'courses'
    ? selectedCourse ? <CourseHome key={selectedCourse.id} api={clients.courses} id={selectedCourse.id} scope={selectedCourse.scope} openChat={openChat} changed={coursesChanged} actions={classmateActions}
      color={courseIndex < 0 ? theme.raised : courseColor(courseIndex).bg} />
      : <CoursesHome api={clients.courses} joined={joined} focusSearch={searchFocus} select={openCourse} />
    : tab === 'messages' ? <MessagesHome list={direct} openChat={openChat} open={setFriendPage}
      counts={unread.counts} refreshCounts={unread.refresh} />
    : tab === 'me' ? <MeHome api={api} auth={auth} member={member} busy={busy} editProfile={() => setAccount('edit')}
      openPrivacy={() => { setTab('messages'); setFriendPage('blocked'); }} openDeletion={() => setAccount('delete')} />
    : <AccountSettings auth={auth} busy={busy} openPassword={() => setAccount('password')} openDeletion={() => setAccount('delete')} />;

  const rail: Rail | null = tab === 'courses' ? {
    items: joined.items.map((course, index) => ({
      id: course.id, label: course.code + ' ' + course.title, text: shortCourseCode(course.code).replace(' ', '\n'),
      bg: courseColor(index).bg, ink: courseColor(index).ink, selected: course.id === courseId,
    })),
    open: openCourse,
    addLabel: '添加课程',
    add: () => { setSelectedCourse(null); setSearchFocus(value => value + 1); },
  } : tab === 'messages' ? {
    items: direct.items.slice(0, railPeople).map(item => {
      const count = Number(item.unreadCount);
      return { id: item.id, label: item.title + (count ? `，${count} 条未读` : ''), text: Array.from(item.title.trim())[0] ?? '?',
        bg: personColor(item.title), ink: theme.rail, person: true, unread: count };
    }),
    open: id => {
      const item = direct.items.find(entry => entry.id === id);
      if (item) openChat(item.id, item.title);
    },
    addLabel: '加好友',
    add: () => setFriendPage('search'),
  } : null;

  return <Shell tab={tab} panelKey={tab + ':' + (courseId ?? '')} rail={rail} unread={Number(unread.counts?.visible ?? 0)}
    openTab={openTab}>
    {content}
  </Shell>;
}
