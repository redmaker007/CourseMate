import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, AppState, FlatList, KeyboardAvoidingView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Action, Field, Notice } from '../ui';
import { courseReportsEnabled } from '../config';
import type { Message } from './chat-api';
import type { Conversation } from './conversation';
import { useResume } from './lifecycle';
import type { OpenReport } from './reporting';

function Bubble({ item, userId, openReport }: { item: Message; userId: string; openReport?: OpenReport }) {
  const mine = userId === item.senderId;
  return <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
    <Text style={styles.sender}>{mine ? '我' : item.senderDisplayName}</Text>
    <Text selectable style={styles.text}>{item.body}</Text>
    <Text style={styles.time}>{new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
    {!mine && item.senderId && openReport
      ? <Action label="举报消息" secondary onPress={() => openReport({ type: 'message', id: item.id, label: item.senderDisplayName + ' 的消息' })} />
      : null}
  </View>;
}

export function Chat({ thread, title, userId, close, openReport }: {
  thread: Conversation; title: string; userId: string; close: () => void; openReport: OpenReport;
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
  const report = state.access?.kind === 'direct' || (state.access?.kind === 'course' && courseReportsEnabled) ? openReport : undefined;
  const length = Array.from(state.draft.trim()).length;

  return <KeyboardAvoidingView behavior="padding" style={[styles.screen, { paddingTop: insets.top }]}>
    <View style={styles.header}>
      <View style={styles.heading}>
        <Action label="返回" secondary onPress={close} />
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {readable ? <Action label={tools ? '收起' : '会话选项'} secondary onPress={() => setTools(value => !value)} /> : null}
      </View>
      {state.connection === 'stale' && readable ? <Notice>连接中断，暂时显示上次加载的消息。</Notice> : null}
      {readable && !canSend ? <Notice>{state.access?.archived ? '课程已归档，只读'
        : state.access?.sendStatus === 'blocked' ? '当前处于拉黑状态，只可查看聊天记录。' : '当前仅可查看聊天记录。'}</Notice> : null}
      {state.error ? <Notice error>{state.error}</Notice> : null}
      {denied || tools || state.connection === 'stale' ? <>
        <Action label={state.busy ? '正在同步…' : '刷新会话'} secondary onPress={check} />
        {tools && state.lastSync ? <Notice>最近同步 {new Date(state.lastSync).toLocaleTimeString()}</Notice> : null}
        {tools && readable && state.access?.kind === 'direct' ? <>
          <Action label="标为已读" secondary disabled={!online || state.busy} onPress={() => { void thread.markRead(); }} />
          <Action label="清除我的聊天记录" secondary disabled={!online || state.busy || (state.access.latest === '0' && !messages.length)}
            onPress={() => Alert.alert('清除我的聊天记录', '只会清除你可见的历史，不影响对方。', [
              { text: '取消', style: 'cancel' },
              { text: '清除', style: 'destructive', onPress: () => { void thread.clear(); } },
            ])} />
        </> : null}
      </> : null}
    </View>
    {readable ? <FlatList
      inverted={messages.length > 0}
      style={styles.list}
      contentContainerStyle={styles.listContent}
      keyboardShouldPersistTaps="handled"
      data={messages}
      keyExtractor={item => item.id}
      renderItem={({ item }) => <Bubble item={item} userId={userId} openReport={report} />}
      ListEmptyComponent={<Notice>{state.busy ? '正在读取消息…' : '暂时没有消息。'}</Notice>}
      ListFooterComponent={state.hasOlder ? <Action label="加载更早消息" secondary disabled={!online || state.busy}
        onPress={() => { void thread.older(); }} /> : undefined}
    /> : <View style={styles.list}>{denied || (state.error && !state.busy)
      ? null : <Notice>正在确认会话访问权限…</Notice>}</View>}
    {canSend ? <View style={[styles.composer, { paddingBottom: Math.max(10, insets.bottom) }]}>
      <Field label="消息" value={state.draft} onChangeText={thread.updateDraft} multiline editable={canEdit} />
      {state.sendError ? <Notice error>{state.sendError}</Notice> : null}
      {length > 4000 ? <Notice error>消息最多 4000 个字符。</Notice> : null}
      <Action label={state.sending ? '正在发送…' : state.failed && state.retryable ? '重试发送' : '发送'}
        disabled={state.busy || !online || !state.retryable || length === 0 || length > 4000} onPress={() => { void thread.send(); }} />
    </View> : null}
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F4F5FA' },
  header: { padding: 12, gap: 8, backgroundColor: '#FFFFFF' },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, flexShrink: 1, color: '#20203A', fontSize: 19, fontWeight: '700' },
  list: { flex: 1, paddingHorizontal: 12 },
  listContent: { gap: 8, paddingVertical: 10 },
  composer: { backgroundColor: '#FFFFFF', padding: 12, gap: 8 },
  bubble: { maxWidth: '85%', borderRadius: 13, paddingHorizontal: 12, paddingVertical: 9, gap: 4 },
  mine: { alignSelf: 'flex-end', backgroundColor: '#E4E5FF' },
  theirs: { alignSelf: 'flex-start', backgroundColor: '#FFFFFF' },
  sender: { fontWeight: '700', color: '#4338CA', fontSize: 13 },
  text: { color: '#20203A', fontSize: 16 },
  time: { fontSize: 12, color: '#54576F' },
});
