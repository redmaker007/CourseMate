import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Action, Badge, IconButton, Notice, Page, Row, Section, SkeletonRows, theme } from '../ui';
import type { OpenChat } from './Courses';
import type { ChatApi, DirectSummary } from './chat-api';
import { DirectRow, type FriendPage } from './Friends';
import { usePage } from './resource';

const keyOf = (item: DirectSummary) => item.id;

/** 消息页：好友申请入口、私信列表，以及好友 / 已屏蔽 / 已拉黑入口。 */
export function MessagesHome({ api, openChat, open, counts, refreshCounts }: {
  api: ChatApi; openChat: OpenChat; open: (page: FriendPage) => void;
  counts: { visible: string; hidden: string } | null; refreshCounts: () => void;
}) {
  const load = useCallback((offset: number) => api.direct('visible', offset), [api]);
  const list = usePage(load, keyOf);
  const hidden = Number(counts?.hidden ?? 0);
  return <Page embedded header={<View style={styles.head}>
    <Text accessibilityRole="header" style={styles.h1}>消息</Text>
    <IconButton label="加好友" glyph="＋" onPress={() => open('search')} />
  </View>}>
    <Row onPress={() => open('invitations')} title="好友申请" leading={<Text style={styles.glyph}>✉</Text>} strong />
    <Row onPress={() => open('friends')} title="好友" leading={<Text style={styles.glyph}>☺</Text>} />
    <Section>{'私信' + (counts && counts.visible !== '0' ? ' · ' + counts.visible + ' 条未读' : '')}</Section>
    {list.error ? <Notice error>{list.error}</Notice> : null}
    {list.busy && !list.items.length ? <SkeletonRows avatar count={5} /> : null}
    {!list.busy && !list.error && !list.items.length ? <Notice>暂时没有私聊。加好友后就能在这里聊天。</Notice> : null}
    {list.items.map(chat => <DirectRow key={chat.id} chat={chat} openChat={openChat} />)}
    {list.hasMore ? <Action label="加载更多" secondary disabled={list.busy} onPress={list.more} /> : null}
    <Action label={list.busy ? '正在读取…' : '刷新私聊'} secondary disabled={list.busy} onPress={() => {
      refreshCounts();
      void list.reload();
    }} />
    <Section>隐私</Section>
    <Row onPress={() => open('hidden')} title="已屏蔽的好友与私聊" trailing={<Badge count={hidden} />}
      label={'已屏蔽的好友与私聊' + (hidden ? `，${hidden} 条未读` : '')} />
    <Row onPress={() => open('blocked')} title="已拉黑" />
  </Page>;
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 6, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: theme.line },
  h1: { flex: 1, color: theme.ink, fontSize: 22, fontWeight: '800' },
  glyph: { width: 24, textAlign: 'center', color: theme.muted, fontSize: 18 },
});
