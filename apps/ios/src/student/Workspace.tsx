import { useMemo, useState } from 'react';
import { randomUUID } from 'expo-crypto';

import type { Auth } from '../auth/session';
import type { Member, MobileApi } from '../auth/api';
import { AccountDeletion, AccountSettings, MyProfile, PasswordSettings } from '../auth/Account';
import { Action } from '../ui';
import { studentRequest } from './api';
import { Courses } from './Courses';
import { createCourses } from './courses-api';
import { Friends } from './Friends';
import { createFriends } from './friends-api';
import { Chat } from './Chat';
import { createChat } from './chat-api';
import { createConversation, type Conversation } from './conversation';
import { Inbox } from './Inbox';
import { ReportModal } from './ReportModal';
import { createReporting, type ReportReason, type ReportReceipt, type ReportTarget } from './reporting';

const tabs = { courses: '课程', friends: '好友', inbox: '私信' } as const;
type Tab = keyof typeof tabs;
const reportKey = (target: ReportTarget) => target.type + ':' + target.id;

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
  const [account, setAccount] = useState<'profile' | 'settings' | 'password' | 'delete' | null>(null);
  const [chat, setChat] = useState<{ id: string; title: string; thread: Conversation } | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [receipts, setReceipts] = useState<Record<string, ReportReceipt>>({});
  const navigation = <>
    {(Object.keys(tabs) as Tab[]).filter(item => item !== tab).map(item =>
      <Action key={item} label={tabs[item]} secondary onPress={() => setTab(item)} />)}
    <Action label="我的" secondary disabled={busy} onPress={() => setAccount('profile')} />
  </>;
  const openChat = (id: string, title: string) => {
    let thread = threads.get(id);
    if (!thread) {
      thread = createConversation(clients.chat, id, userId, randomUUID);
      threads.set(id, thread);
    }
    setChat({ id, title, thread });
  };
  async function submitReport(target: ReportTarget, reason: ReportReason, details: string) {
    const receipt = await clients.report(target, reason, details);
    setReceipts(current => ({ ...current, [reportKey(target)]: receipt }));
    return receipt;
  }
  const reportModal = reportTarget
    ? <ReportModal target={reportTarget} report={submitReport} priorReceipt={receipts[reportKey(reportTarget)]}
      close={() => setReportTarget(null)} /> : null;
  if (chat) return <>
    <Chat key={chat.id} thread={chat.thread} title={chat.title} userId={userId} close={() => setChat(null)} openReport={setReportTarget} />
    {reportModal}
  </>;
  if (account === 'profile') return <MyProfile api={api} auth={auth} member={member} busy={busy}
    close={() => setAccount(null)} openSettings={() => setAccount('settings')} />;
  if (account === 'settings') return <AccountSettings auth={auth} busy={busy} close={() => setAccount('profile')}
    openPassword={() => setAccount('password')} openDeletion={() => setAccount('delete')} />;
  if (account === 'password') return <PasswordSettings api={api} auth={auth} busy={busy} close={() => setAccount('settings')} />;
  if (account === 'delete') return <AccountDeletion auth={auth} busy={busy} close={() => setAccount('settings')} />;
  if (tab === 'courses') return <Courses api={clients.courses} openChat={openChat} navigation={navigation} />;
  if (tab === 'friends') return <>
    <Friends api={clients.friends} openChat={openChat} navigation={navigation} openReport={setReportTarget} />
    {reportModal}
  </>;
  return <Inbox api={clients.chat} openChat={openChat} navigation={navigation} />;
}
