import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { Action, Notice, Screen } from '../ui';
import type { OpenChat } from './Courses';
import type { ChatApi, DirectSummary } from './chat-api';
import { usePage } from './resource';
import { useResume } from './lifecycle';

const keyOf = (item: DirectSummary) => item.id;

function InboxList({ api, scope, openChat, refreshCounts }: {
  api: ChatApi; scope: 'visible' | 'hidden'; openChat: OpenChat; refreshCounts: () => void;
}) {
  const load = useCallback((offset: number) => api.direct(scope, offset), [api, scope]);
  const list = usePage(load, keyOf);
  return <>
    {list.error ? <Notice error>{list.error}</Notice> : null}
    {!list.busy && !list.error && !list.items.length ? <Notice>暂时没有私聊。</Notice> : null}
    {list.items.map(chat => <Action key={chat.id} label={chat.title + (chat.unreadCount === '0' ? '' : ' · ' + chat.unreadCount + ' 条未读')}
      secondary onPress={() => openChat(chat.id, chat.title)} />)}
    {list.hasMore ? <Action label="加载更多" secondary disabled={list.busy} onPress={list.more} /> : null}
    <Action label={list.busy ? '正在读取…' : '刷新私聊'} secondary disabled={list.busy} onPress={() => {
      refreshCounts();
      void list.reload();
    }} />
  </>;
}

export function Inbox({ api, openChat, navigation }: { api: ChatApi; openChat: OpenChat; navigation: ReactNode }) {
  const [scope, setScope] = useState<'visible' | 'hidden'>('visible');
  const [counts, setCounts] = useState<Awaited<ReturnType<ChatApi['unread']>> | null>(null);
  const revision = useRef(0);
  const refreshCounts = useCallback(() => {
    const attempt = ++revision.current;
    setCounts(null);
    void api.unread().then(result => { if (attempt === revision.current) setCounts(result); }, () => undefined);
  }, [api]);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) refreshCounts(); });
    return () => { active = false; revision.current += 1; };
  }, [refreshCounts, scope]);
  useResume(refreshCounts);
  return <Screen title={scope === 'visible' ? '私信' : '已屏蔽的私聊'}>
    {navigation}
    {counts ? <Notice>{counts[scope]} 条未读</Notice> : null}
    <Action label={scope === 'visible' ? '查看已屏蔽的私聊' : '返回普通私聊'} secondary
      onPress={() => setScope(scope === 'visible' ? 'hidden' : 'visible')} />
    <InboxList key={scope} api={api} scope={scope} openChat={openChat} refreshCounts={refreshCounts} />
  </Screen>;
}
