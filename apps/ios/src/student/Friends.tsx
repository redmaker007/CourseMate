import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert } from 'react-native';

import { MobileApiError } from '../auth/api';
import { Action, Field, Notice, Screen } from '../ui';
import { messageFor } from './api';
import type { OpenChat } from './Courses';
import type { Blocked, Found, Friend, FriendsApi, Invitation } from './friends-api';
import { useResume } from './lifecycle';
import { usePage } from './resource';
import type { OpenReport } from './reporting';

const tabs = {
  visible: '好友', hidden: '已屏蔽', invitations: '好友申请', blocked: '已拉黑', search: '找同学',
} as const;
type Tab = keyof typeof tabs;
const personKey = ({ memberId }: { memberId: string }) => memberId;
const requestKey = ({ requestId }: Invitation) => requestId;
const canUnblock = (status: Friend['blockStatus']) => status === 'blocked_by_me' || status === 'mutual';
const needsRelationshipCheck = (error: unknown) => !(error instanceof MobileApiError) || [
  'temporarily_unavailable', 'invalid_response', 'already_pending', 'already_friends',
  'incoming_request', 'not_available', 'not_found', 'not_friends', 'expired', 'blocked',
].includes(error.status);

function useWork() {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  async function run(action: () => Promise<string | void>, field?: 'note' | 'message') {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const text = await action();
      if (text) setFeedback({ text, error: false });
    } catch (error) {
      const fieldError = field && error instanceof MobileApiError ? error.fieldErrors[field] : undefined;
      setFeedback({ text: fieldError ?? messageFor(error), error: true });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return {
    busy, run, clear: () => setFeedback(null),
    notice: feedback ? <Notice error={feedback.error}>{feedback.text}</Notice> : null,
  };
}

function Pages({ list }: { list: { error: string; busy: boolean; items: unknown[]; hasMore: boolean; more: () => void; reload: () => Promise<void> } }) {
  return <>
    {list.error ? <Notice error>{list.error}</Notice> : null}
    {!list.busy && !list.error && !list.items.length ? <Notice>暂时没有记录。</Notice> : null}
    {list.hasMore ? <Action label="加载更多" secondary disabled={list.busy} onPress={list.more} /> : null}
    <Action label={list.busy ? '正在读取…' : '刷新列表'} secondary disabled={list.busy} onPress={() => { void list.reload(); }} />
  </>;
}

function FriendList({ api, scope, select }: { api: FriendsApi; scope: 'visible' | 'hidden'; select: (id: string) => void }) {
  const load = useCallback((offset: number) => api.list(scope, offset), [api, scope]);
  const list = usePage<Friend>(load, personKey);
  return <>
    {list.items.map(item => <Action key={item.memberId} label={item.effectiveName} secondary onPress={() => select(item.memberId)} />)}
    <Pages list={list} />
  </>;
}

function Invitations({ api, openChat, openReport }: { api: FriendsApi; openChat: OpenChat; openReport: OpenReport }) {
  const list = usePage(api.invitations, requestKey);
  const work = useWork();
  const [chat, setChat] = useState<{ id: string; title: string } | null>(null);
  const labels = { pending: '待处理', accepted: '已接受', rejected: '已拒绝', expired: '已过期' };
  function respond(item: Invitation, decision: 'accept' | 'reject') {
    void work.run(async () => {
      setChat(null);
      let response;
      try {
        response = await api.respond(item.requestId, decision);
      } finally {
        await list.reload();
      }
      if (response.conversationId) setChat({ id: response.conversationId, title: item.displayName });
      return response.accepted ? '申请已接受。' : '申请已拒绝。';
    });
  }
  return <>
    {work.notice}
    {chat ? <Action label="打开已接受的私聊" onPress={() => openChat(chat.id, chat.title)} /> : null}
    {list.items.map(item => <InvitationRow key={item.requestId} item={item} label={labels[item.status]}
      disabled={work.busy || list.busy || !!list.error}
      respond={respond} openReport={openReport} />)}
    <Pages list={list} />
  </>;
}

function InvitationRow({ item, label, disabled, respond, openReport }: {
  item: Invitation; label: string; disabled: boolean; respond: (item: Invitation, decision: 'accept' | 'reject') => void;
  openReport: OpenReport;
}) {
  return <>
    <Notice>{item.displayName} · {item.direction === 'incoming' ? '收到' : '发出'} · {label}</Notice>
    <Notice>{item.message}</Notice>
    {item.direction === 'incoming' && item.status === 'pending' ? <>
      <Action label={'接受 ' + item.displayName + ' 的申请'} disabled={disabled} onPress={() => respond(item, 'accept')} />
      <Action label={'拒绝 ' + item.displayName + ' 的申请'} secondary disabled={disabled} onPress={() => respond(item, 'reject')} />
    </> : null}
    {item.direction === 'incoming' ? <Action label="举报好友申请" secondary disabled={disabled}
      onPress={() => openReport({ type: 'friend_request', id: item.requestId, label: item.displayName + ' 的好友申请' })} /> : null}
  </>;
}

function BlockedList({ api, openChat }: { api: FriendsApi; openChat: OpenChat }) {
  const list = usePage<Blocked>(api.blocked, personKey);
  const work = useWork();
  return <>
    {work.notice}
    {list.items.map(item => <BlockedRow key={item.memberId} item={item} busy={work.busy || list.busy || !!list.error} openChat={openChat}
      unblock={() => { void work.run(async () => {
        try {
          await api.block(item.memberId, false);
        } finally {
          await list.reload();
        }
        return '已解除你设置的拉黑。';
      }); }} />)}
    <Pages list={list} />
  </>;
}

function BlockedRow({ item, busy, openChat, unblock }: { item: Blocked; busy: boolean; openChat: OpenChat; unblock: () => void }) {
  return <>
    <Notice>{item.displayName}</Notice>
    {item.conversationId ? <Action label="查看私聊记录" secondary disabled={busy}
      onPress={() => { if (item.conversationId) openChat(item.conversationId, item.displayName); }} /> : null}
    <Action label={'解除对 ' + item.displayName + ' 的拉黑'} secondary onPress={unblock} disabled={busy} />
  </>;
}

function FriendDetail({ api, id, close, openChat, openReport }: {
  api: FriendsApi; id: string; close: () => void; openChat: OpenChat; openReport: OpenReport;
}) {
  const [friend, setFriend] = useState<Friend | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState('');
  const [version, setVersion] = useState(0);
  const work = useWork();
  useEffect(() => {
    let active = true;
    api.detail(id).then(data => {
      if (!active) return;
      setFriend(data);
      setReadError('');
    }, error => {
      if (!active) return;
      setFriend(null);
      setReadError(messageFor(error));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, id, version]);
  const reload = () => {
    setLoading(true);
    setVersion(value => value + 1);
  };
  useResume(reload);
  const busy = work.busy || loading;
  const noteValue = note ?? (friend && friend.effectiveName !== friend.displayName ? friend.effectiveName : '');
  function mutate(action: () => Promise<void>, message: string, field?: 'note') {
    void work.run(async () => {
      try {
        await action();
      } catch (error) {
        if (needsRelationshipCheck(error)) reload();
        throw error;
      }
      if (field === 'note') setNote(null);
      reload();
      return message;
    }, field);
  }
  return <Screen title={friend?.effectiveName ?? '好友资料'}>
    <Action label="返回好友" secondary onPress={close} />
    {work.notice}
    {readError ? <Notice error>{readError}</Notice> : null}
    {friend ? <>
      <Notice>{friend.displayName}{friend.major ? ' · ' + friend.major : ''}</Notice>
      <Action label="举报个人资料" secondary disabled={busy}
        onPress={() => openReport({ type: 'profile', id: friend.memberId, label: friend.displayName + ' 的资料' })} />
      {friend.sharedCourses.length ? <Notice>共同课程：{friend.sharedCourses.map(course => course.code).join('、')}</Notice> : null}
      <Field label="好友备注（仅自己可见）" value={noteValue} onChangeText={setNote} editable={!busy} />
      <Action label="保存备注" secondary disabled={busy} onPress={() => mutate(() => api.note(id, noteValue), '已更新备注。', 'note')} />
      {friend.conversationId ? <Action label="打开私聊" disabled={busy}
        onPress={() => { if (friend.conversationId) openChat(friend.conversationId, friend.effectiveName); }} /> : null}
      <Action label={friend.hidden ? '解除屏蔽' : '屏蔽好友'} secondary disabled={busy}
        onPress={() => mutate(() => api.hide(id, !friend.hidden), friend.hidden ? '已解除屏蔽。' : '已移到已屏蔽列表。')} />
      {friend.blockStatus === 'blocked_by_other' || friend.blockStatus === 'mutual' ? <Notice>对方已限制联系。</Notice> : null}
      <Action label={canUnblock(friend.blockStatus) ? '解除我设置的拉黑' : '拉黑'} secondary disabled={busy}
        onPress={() => {
          const unblock = canUnblock(friend.blockStatus);
          mutate(() => api.block(id, !unblock), unblock ? '已解除你设置的拉黑。' : '已拉黑。');
        }} />
      <Action label="删除好友" secondary disabled={busy} onPress={() => Alert.alert(
        '删除好友', '将解除好友关系，已有聊天记录仍保留。', [
          { text: '取消', style: 'cancel' },
          { text: '删除', style: 'destructive', onPress: () => mutate(async () => { await api.remove(id); close(); }, '已删除好友。') },
        ],
      )} />
    </> : null}
    <Action label={loading ? '正在读取…' : '刷新好友资料'} secondary disabled={busy} onPress={reload} />
  </Screen>;
}

function FindMember({ api, select, openReport }: { api: FriendsApi; select: (id: string) => void; openReport: OpenReport }) {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const work = useWork();
  async function lookup() {
    setFound(await api.search(email));
  }
  async function reread() {
    setFound(null);
    try {
      await lookup();
      return true;
    } catch {
      return false;
    }
  }
  function mutate(action: () => Promise<string>, field?: 'message') {
    void work.run(async () => {
      let result: string;
      try {
        result = await action();
      } catch (error) {
        if (needsRelationshipCheck(error)) await reread();
        throw error;
      }
      return await reread() ? result : result + '暂时无法刷新关系，请重新查找。';
    }, field);
  }
  return <>
    <Field label="对方学校邮箱" value={email} editable={!work.busy} keyboardType="email-address" autoCapitalize="none"
      onChangeText={value => { setEmail(value); setFound(null); setMessage(''); work.clear(); }} />
    <Action label={work.busy ? '正在处理…' : '查找'} disabled={work.busy || !email.trim()}
      onPress={() => { setFound(null); void work.run(lookup); }} />
    {work.notice}
    {found ? <>
      <Notice>{found.displayName}{found.major ? ' · ' + found.major : ''}</Notice>
      <Action label="举报个人资料" secondary disabled={work.busy}
        onPress={() => openReport({ type: 'profile', id: found.memberId, label: found.displayName + ' 的资料' })} />
      {found.relationship === 'friend' ? <Action label="查看好友资料" secondary disabled={work.busy} onPress={() => select(found.memberId)} /> : null}
      {found.relationship === 'outgoing_request' ? <Notice>已发送申请，等待对方处理。</Notice> : null}
      {found.relationship === 'incoming_request' && found.incomingRequestId ? <Action label="接受对方的申请" disabled={work.busy}
        onPress={() => {
          const requestId = found.incomingRequestId;
          if (requestId) mutate(async () => {
            const result = await api.respond(requestId, 'accept');
            return result.accepted ? '申请已接受。' : '该申请已被拒绝。';
          });
        }} /> : null}
      {found.relationship === 'none' && found.blockStatus === 'none' ? <>
        <Field label="申请附言" value={message} editable={!work.busy} multiline onChangeText={setMessage} />
        <Action label="发送好友申请" disabled={work.busy || !message.trim()} onPress={() => mutate(async () => {
          await api.invite(found.memberId, message);
          setMessage('');
          return '已发送好友申请。';
        }, 'message')} />
      </> : null}
      {found.relationship === 'blocked' ? <Notice>当前关系不允许发送好友申请。</Notice> : null}
      <Action label={canUnblock(found.blockStatus) ? '解除我设置的拉黑' : '拉黑'} secondary disabled={work.busy}
        onPress={() => mutate(async () => {
          const unblock = canUnblock(found.blockStatus);
          await api.block(found.memberId, !unblock);
          return unblock ? '已解除你设置的拉黑。' : '已拉黑。';
        })} />
    </> : null}
  </>;
}

export function Friends({ api, openChat, navigation, openReport }: {
  api: FriendsApi; openChat: OpenChat; navigation: ReactNode; openReport: OpenReport;
}) {
  const [tab, setTab] = useState<Tab>('visible');
  const [selected, setSelected] = useState<string | null>(null);
  if (selected) return <FriendDetail key={selected} id={selected} api={api} openChat={openChat} openReport={openReport}
    close={() => setSelected(current => current === selected ? null : current)} />;
  return <Screen title={tabs[tab]}>
    {navigation}
    {(Object.keys(tabs) as Tab[]).filter(item => item !== tab).map(item =>
      <Action key={item} label={tabs[item]} secondary onPress={() => setTab(item)} />)}
    {tab === 'visible' || tab === 'hidden' ? <FriendList key={tab} api={api} scope={tab} select={setSelected} /> : null}
    {tab === 'invitations' ? <Invitations api={api} openChat={openChat} openReport={openReport} /> : null}
    {tab === 'blocked' ? <BlockedList api={api} openChat={openChat} /> : null}
    {tab === 'search' ? <FindMember api={api} select={setSelected} openReport={openReport} /> : null}
  </Screen>;
}
