import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, AppState, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Action, Avatar, Header, IconButton, Notice, theme } from '../ui';
import { courseReportsEnabled } from '../config';
import type { Message } from './chat-api';
import type { Conversation } from './conversation';
import { personColor } from './course-style';
import { useResume } from './lifecycle';
import type { OpenReport } from './reporting';

/** 私聊顶部资料卡需要的信息；读不到（如已解除好友）时不显示卡片。 */
export type Peer = { displayName: string; major: string | null; sharedCourses: { id: string; code: string }[] };

function PeerCard({ peer }: { peer: Peer }) {
  return <View style={styles.peer}>
    <Avatar name={peer.displayName} color={personColor(peer.displayName)} size={64} />
    <Text style={styles.peerName}>{peer.displayName}</Text>
    {peer.major ? <Text style={styles.time}>{peer.major}</Text> : null}
    {peer.sharedCourses.length ? <View style={styles.chips}>
      {peer.sharedCourses.map(course => <Text key={course.id} style={styles.chip}>{course.code}</Text>)}
      <Text style={styles.time}>共同课程</Text>
    </View> : null}
  </View>;
}

const time = (value: string) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const day = (value: string) => new Date(value).toDateString();
const sameGroup = (a: Message, b: Message | undefined) => !!b && a.senderId === b.senderId && day(a.createdAt) === day(b.createdAt)
  && Math.abs(Date.parse(a.createdAt) - Date.parse(b.createdAt)) < 5 * 60_000;

/** 平铺消息：同一人 5 分钟内的连续消息只在第一条显示头像和名字。 */
function MessageRow({ item, older, userId, openReport }: {
  item: Message; older?: Message; userId: string; openReport?: OpenReport;
}) {
  const mine = userId === item.senderId;
  const name = mine ? '我' : item.senderDisplayName;
  const grouped = sameGroup(item, older);
  const newDay = !older || day(item.createdAt) !== day(older.createdAt);
  const report = !mine && item.senderId && openReport
    ? () => openReport({ type: 'message', id: item.id, label: item.senderDisplayName + ' 的消息' }) : undefined;
  const menu = report ? () => Alert.alert(item.senderDisplayName + ' 的消息', undefined, [
    { text: '举报消息', style: 'destructive', onPress: report },
    { text: '取消', style: 'cancel' },
  ]) : undefined;
  return <View>
    {newDay ? <View style={styles.dayLine}>
      <View style={styles.rule} />
      <Text style={styles.dayText}>{new Date(item.createdAt).toLocaleDateString()}</Text>
      <View style={styles.rule} />
    </View> : null}
    <Pressable onLongPress={menu} delayLongPress={350} accessibilityLabel={`${name}，${time(item.createdAt)}：${item.body}`}
      accessibilityActions={report ? [{ name: 'report', label: '举报消息' }] : undefined}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'report') report?.(); }}
      style={({ pressed }) => [styles.message, !grouped && styles.messageStart, pressed && menu && styles.pressed]}>
      <View style={styles.gutter}>{grouped ? null : <Avatar name={name} color={mine ? '#818cf8' : personColor(item.senderDisplayName)} size={38} />}</View>
      <View style={styles.messageBody}>
        {grouped ? null : <View style={styles.meta}>
          <Text numberOfLines={1} style={[styles.sender, { color: mine ? theme.ink : theme.link }]}>{name}</Text>
          <Text style={styles.time}>{time(item.createdAt)}</Text>
        </View>}
        <Text selectable style={styles.text}>{item.body}</Text>
      </View>
    </Pressable>
  </View>;
}

export function Chat({ thread, title, subtitle, userId, close, openReport, openProfile, loadPeer }: {
  thread: Conversation; title: string; subtitle?: string; userId: string; close: () => void; openReport: OpenReport;
  openProfile?: (memberId: string) => void; loadPeer?: (memberId: string) => Promise<Peer>;
}) {
  const state = useSyncExternalStore(thread.subscribe, thread.snapshot, thread.snapshot);
  const insets = useSafeAreaInsets();
  const [tools, setTools] = useState(false);
  const [verified, setVerified] = useState(false);
  const verifiedRef = useRef(false);
  const checkVersion = useRef(0);
  const check = useCallback(() => {
    const version = ++checkVersion.current;
    void thread.recheck().then(ok => {
      if (!ok || version !== checkVersion.current) return;
      verifiedRef.current = true;
      setVerified(true);
    });
  }, [thread]);

  useEffect(() => {
    let active = true;
    let tick = 0;
    void Promise.resolve().then(() => { if (active) check(); });
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active' || thread.snapshot().busy) return;
      if (!verifiedRef.current) check();
      else void thread.poll(++tick % 4 === 0);
    }, 8_000);
    return () => { active = false; clearInterval(timer); checkVersion.current += 1; };
  }, [thread, check]);
  useResume(check);

  const messages = useMemo(() => state.messages.slice().reverse(), [state.messages]);
  const denied = state.connection === 'denied';
  const online = state.connection === 'online';
  const readable = verified && state.access != null && !denied;
  const canSend = readable && state.access?.sendStatus === 'allowed' && !state.access.archived;
  const canEdit = !state.sending && canSend;
  const direct = state.access?.kind === 'direct';
  const report = direct || (state.access?.kind === 'course' && courseReportsEnabled) ? openReport : undefined;
  const length = Array.from(state.draft.trim()).length;
  const peerId = state.access?.kind === 'direct' ? state.access.otherMemberId : null;
  const [peer, setPeer] = useState<{ id: string; value: Peer } | null>(null);
  useEffect(() => {
    if (!peerId || !loadPeer) return;
    let active = true;
    loadPeer(peerId).then(value => { if (active) setPeer({ id: peerId, value }); }, () => undefined);
    return () => { active = false; };
  }, [peerId, loadPeer]);
  const sendable = !state.busy && online && state.retryable && length > 0 && length <= 4000;

  return <KeyboardAvoidingView behavior="padding" style={[styles.screen, { paddingTop: insets.top }]}>
    <Header title={direct || !state.access ? title : '# ' + title} subtitle={subtitle} back={close}
      right={<>
        {openProfile && peerId ? <IconButton label="对方资料：备注、屏蔽、拉黑、举报" glyph="ⓘ" onPress={() => openProfile(peerId)} /> : null}
        {readable ? <IconButton label={tools ? '收起会话选项' : '会话选项'} glyph={tools ? '✕' : '⋯'} onPress={() => setTools(value => !value)} /> : null}
      </>} />
    {state.connection === 'stale' && readable || (readable && !canSend) || state.error || denied || tools ? <View style={styles.notices}>
      {state.connection === 'stale' && readable ? <Notice>连接中断，暂时显示上次加载的消息。</Notice> : null}
      {readable && !canSend ? <Notice>{state.access?.archived ? '课程已归档，只读'
        : state.access?.sendStatus === 'blocked' ? '当前处于拉黑状态，只可查看聊天记录。' : '当前仅可查看聊天记录。'}</Notice> : null}
      {state.error ? <Notice error>{state.error}</Notice> : null}
      {denied || tools || state.connection === 'stale' ? <>
        <Action label={state.busy ? '正在同步…' : '刷新会话'} secondary onPress={check} />
        {tools && state.lastSync ? <Notice>最近同步 {new Date(state.lastSync).toLocaleTimeString()}</Notice> : null}
        {tools && readable && state.access?.kind === 'direct' ? <>
          <Action label="标为已读" secondary disabled={!online || state.busy} onPress={() => { void thread.markRead(); }} />
          <Action label="清除我的聊天记录" danger disabled={!online || state.busy || (state.access.latest === '0' && !messages.length)}
            onPress={() => Alert.alert('清除我的聊天记录', '只会清除你可见的历史，不影响对方。', [
              { text: '取消', style: 'cancel' },
              { text: '清除', style: 'destructive', onPress: () => { void thread.clear(); } },
            ])} />
        </> : null}
        {tools && report ? <Notice>长按别人的消息可以举报。</Notice> : null}
      </> : null}
    </View> : null}
    {readable ? <FlatList
      inverted={messages.length > 0}
      style={styles.list}
      contentContainerStyle={styles.listContent}
      keyboardShouldPersistTaps="handled"
      data={messages}
      keyExtractor={item => item.id}
      renderItem={({ item, index }) => <MessageRow item={item} older={messages[index + 1]} userId={userId} openReport={report} />}
      ListEmptyComponent={<View style={styles.empty}><Notice>{state.busy ? '正在读取消息…' : '暂时没有消息，打个招呼吧。'}</Notice></View>}
      ListFooterComponent={state.hasOlder ? <View style={styles.older}><Action label="加载更早消息" secondary disabled={!online || state.busy}
        onPress={() => { void thread.older(); }} /></View> : peer && peer.id === peerId ? <PeerCard peer={peer.value} /> : undefined}
    /> : <View style={[styles.list, styles.empty]}>{denied || (state.error && !state.busy)
      ? null : <Notice>正在确认会话访问权限…</Notice>}</View>}
    {canSend ? <View style={[styles.composer, { paddingBottom: Math.max(10, insets.bottom) }]}>
      {state.sendError ? <Notice error>{state.sendError}</Notice> : null}
      {length > 4000 ? <Notice error>消息最多 4000 个字符。</Notice> : null}
      <View style={styles.inputRow}>
        <TextInput value={state.draft} onChangeText={thread.updateDraft} multiline editable={canEdit}
          accessibilityLabel="发消息" placeholder={direct ? '发消息给 @' + title : '发消息到 #' + title}
          placeholderTextColor={theme.muted} keyboardAppearance="dark" style={styles.input} />
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !sendable }} disabled={!sendable}
          accessibilityLabel={state.sending ? '正在发送' : state.failed && state.retryable ? '重试发送' : '发送'}
          onPress={() => { void thread.send(); }} style={[styles.send, !sendable && styles.sendOff]}>
          <Text style={styles.sendGlyph}>{state.sending ? '…' : state.failed && state.retryable ? '↻' : '↑'}</Text>
        </Pressable>
      </View>
    </View> : null}
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.chat },
  notices: { padding: 12, gap: 8, borderBottomWidth: 1, borderBottomColor: theme.line, backgroundColor: theme.panel },
  list: { flex: 1 },
  listContent: { paddingVertical: 10 },
  empty: { padding: 24, alignItems: 'center' },
  older: { padding: 12 },
  peer: { alignItems: 'flex-start', gap: 4, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12 },
  peerName: { color: theme.ink, fontSize: 22, fontWeight: '800', marginTop: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 6 },
  chip: { color: theme.ink, fontSize: 12, fontWeight: '700', backgroundColor: theme.card, borderRadius: 6, overflow: 'hidden',
    paddingHorizontal: 8, paddingVertical: 3 },
  dayLine: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  rule: { flex: 1, height: 1, backgroundColor: theme.lineStrong },
  dayText: { color: theme.muted, fontSize: 12, fontWeight: '600' },
  message: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 2 },
  messageStart: { paddingTop: 10 },
  pressed: { backgroundColor: theme.panel },
  gutter: { width: 38 },
  messageBody: { flex: 1, minWidth: 0, gap: 2 },
  meta: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  sender: { flexShrink: 1, fontSize: 15, fontWeight: '700' },
  time: { color: theme.muted, fontSize: 12 },
  text: { color: theme.ink, fontSize: 16, lineHeight: 22 },
  composer: { paddingHorizontal: 12, paddingTop: 8, gap: 6, backgroundColor: theme.chat },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, minHeight: 44, maxHeight: 140, color: theme.ink, fontSize: 16, backgroundColor: theme.card,
    borderRadius: 22, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11 },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: theme.brand, alignItems: 'center', justifyContent: 'center' },
  sendOff: { backgroundColor: theme.card },
  sendGlyph: { color: '#ffffff', fontSize: 20, fontWeight: '800' },
});
