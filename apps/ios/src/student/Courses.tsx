import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Action, IconButton, Loading, Notice, Page, Row, Section, Segments, SkeletonRows, theme } from '../ui';
import { messageFor } from './api';
import type { CourseDetail, CoursesApi } from './courses-api';
import { courseColor } from './course-style';
import { useResume } from './lifecycle';
import { usePage } from './resource';

export type OpenChat = (id: string, title: string, subtitle?: string, memberId?: string) => void;
export type CourseRow = {
  id: string; code: string; title: string; term: string; joined?: boolean; memberCount?: number;
};
type PageList<T> = ReturnType<typeof usePage<T>>;
const courseKey = (item: CourseRow) => item.id;

function Dot({ color }: { color: string }) {
  return <View style={[styles.dot, { backgroundColor: color }]} />;
}

function CourseRows({ list, colorOf, select, empty }: {
  list: PageList<CourseRow>; colorOf: (id: string) => string; select: (id: string) => void; empty: string;
}) {
  return <>
    {list.error ? <Notice error>{list.error}</Notice> : null}
    {list.busy && !list.items.length ? <SkeletonRows /> : null}
    {!list.busy && !list.error && !list.items.length ? <Notice>{empty}</Notice> : null}
    {list.items.map(course => <Row key={course.id} label={course.code + ' ' + course.title} onPress={() => select(course.id)}
      leading={<Dot color={colorOf(course.id)} />} title={course.code + '  ' + course.title}
      detail={[course.term, course.joined ? '已加入' : '',
        course.memberCount === undefined ? '' : course.memberCount + ' 位成员'].filter(Boolean).join(' · ')} />)}
    {list.hasMore ? <Action label="加载更多" secondary disabled={list.busy} onPress={list.more} /> : null}
  </>;
}

function OtherCourses({ api, phrase, colorOf, select }: {
  api: CoursesApi; phrase: string; colorOf: (id: string) => string; select: (id: string) => void;
}) {
  const load = useCallback((offset: number) =>
    phrase ? api.search(phrase, offset) : api.list('archived', offset), [api, phrase]);
  const list = usePage<CourseRow>(load, courseKey);
  return <CourseRows list={list} colorOf={colorOf} select={select} empty={phrase ? '没有匹配的课程。' : '还没有归档课程。'} />;
}

/** 课表首页：搜课入口 + 已加入课程。joined 由外层持有，课程栏共用同一份数据。 */
export function CoursesHome({ api, joined, select, focusSearch }: {
  api: CoursesApi; joined: PageList<CourseRow>; select: (id: string) => void; focusSearch: number;
}) {
  const [scope, setScope] = useState<'current' | 'archived'>('current');
  const [input, setInput] = useState('');
  const [phrase, setPhrase] = useState('');
  const search = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => { if (focusSearch) search.current?.focus(); }, [focusSearch]);
  const colorOf = (id: string) => {
    const index = joined.items.findIndex(item => item.id === id);
    return index < 0 ? theme.lineStrong : courseColor(index).bg;
  };
  const term = joined.items[0]?.term;
  return <Page embedded header={<View style={styles.head}>
    <Text accessibilityRole="header" style={styles.h1}>{phrase ? '搜索课程' : '课表'}</Text>
    {term && !phrase ? <Text style={styles.sub}>{term}</Text> : null}
  </View>}>
    <View style={styles.search}>
      <Text style={styles.searchIcon}>⌕</Text>
      <TextInput ref={search} value={input} maxLength={120} onChangeText={setInput} returnKeyType="search"
        accessibilityLabel="搜索课号或课程名称" placeholder="搜索课号，加入课程群" placeholderTextColor={theme.muted}
        keyboardAppearance="dark" style={styles.searchInput} onSubmitEditing={() => setPhrase(input.trim())} />
      {input ? <Pressable accessibilityRole="button" accessibilityLabel="清除搜索" hitSlop={8}
        onPress={() => { setInput(''); setPhrase(''); }}><Text style={styles.searchIcon}>✕</Text></Pressable> : null}
    </View>
    {phrase ? <>
      <Section>搜索结果</Section>
      <OtherCourses key={'search:' + phrase} api={api} phrase={phrase} colorOf={colorOf} select={select} />
    </> : <>
      <Segments value={scope} onChange={setScope} options={{ current: '当前课程', archived: '归档课程' }} />
      {scope === 'current' ? <>
        <Section>{'已加入的课程' + (joined.items.length ? ' · ' + joined.items.length : '')}</Section>
        <CourseRows list={joined} colorOf={colorOf} select={select} empty="还没有加入课程，先搜索课号试试。" />
        <Action label={joined.busy ? '正在读取…' : '刷新课程'} secondary disabled={joined.busy}
          onPress={() => { void joined.reload(); }} />
      </> : <OtherCourses key="archived" api={api} phrase="" colorOf={colorOf} select={select} />}
    </>}
  </Page>;
}

/** 单门课程：课程色横幅、课程群聊入口、加入 / 退出。 */
export function CourseHome({ api, id, color, openChat, changed }: {
  api: CoursesApi; id: string; color: string; openChat: OpenChat; changed: () => void;
}) {
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [working, setWorking] = useState(true);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const action = useRef(false);

  const read = useCallback(async (change?: 'join' | 'leave') => {
    if (action.current) return;
    action.current = true;
    const attempt = ++generation.current;
    setWorking(true);
    setError('');
    let banner = '';
    if (change) {
      try {
        await api.membership(id, change);
      } catch (problem) {
        banner = messageFor(problem);
      }
      if (attempt === generation.current) setCourse(null);
      changed();
    }
    try {
      const result = await api.detail(id);
      if (attempt === generation.current) setCourse(result);
    } catch (problem) {
      if (attempt === generation.current) {
        setCourse(null);
        banner = messageFor(problem);
      }
    } finally {
      if (attempt === generation.current) {
        setError(banner);
        setWorking(false);
      }
      action.current = false;
    }
  }, [api, id, changed]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) return read(); });
    return () => { active = false; generation.current += 1; action.current = false; };
  }, [read]);
  useResume(() => { void read(); });

  const menu = () => Alert.alert(course ? course.code : '课程', undefined, [
    { text: '刷新', onPress: () => { void read(); } },
    ...(course?.canLeave ? [{ text: '退出课程', style: 'destructive' as const, onPress: () => Alert.alert(
      '退出课程', '退出后将无法访问该课程的群聊。', [
        { text: '取消', style: 'cancel' },
        { text: '退出', style: 'destructive', onPress: () => { void read('leave'); } },
      ]) }] : []),
    { text: '取消', style: 'cancel' },
  ]);
  const status = course ? course.archived ? '已归档，只读' : course.joined ? '已加入' : '未加入' : '';

  return <Page embedded header={<>
    <View style={[styles.banner, { backgroundColor: color }]}>
      <View style={styles.bannerButton}><IconButton label="课程选项" glyph="⋯" disabled={working} onPress={menu} /></View>
    </View>
    <View style={styles.head}>
      <Text accessibilityRole="header" style={styles.h1}>{course?.code ?? '课程'}</Text>
      {course ? <>
        <Text style={styles.courseTitle}>{course.title}</Text>
        <Text style={styles.sub}>{course.term} · {status}</Text>
      </> : null}
    </View>
  </>}>
    {error ? <Notice error>{error}</Notice> : null}
    {!course && working ? <Loading /> : null}
    {course ? <>
      {course.joined && course.conversationId ? <>
        <Section>聊天</Section>
        <Row label="打开课程群聊" onPress={() => { if (course.conversationId) openChat(course.conversationId, '课程群聊', course.code + ' · ' + course.title); }}
          disabled={working} leading={<Text style={styles.hash}>#</Text>} title="课程群聊" strong />
      </> : null}
      {course.canJoin ? <>
        <Notice>加入后可以进入课程群聊，认识同课同学。</Notice>
        <Action label={working ? '正在处理…' : '加入课程'} disabled={working} onPress={() => { void read('join'); }} />
      </> : null}
      {course.archived ? <Notice>本课程已归档，群聊只能查看。</Notice> : null}
    </> : !working ? <Action label="重试" secondary onPress={() => { void read(); }} /> : null}
  </Page>;
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, gap: 2, borderBottomWidth: 1, borderBottomColor: theme.line },
  h1: { color: theme.ink, fontSize: 22, fontWeight: '800' },
  sub: { color: theme.muted, fontSize: 13 },
  courseTitle: { color: theme.soft, fontSize: 14 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, paddingHorizontal: 12, borderRadius: 10, backgroundColor: theme.rail },
  searchIcon: { color: theme.muted, fontSize: 16 },
  searchInput: { flex: 1, minWidth: 0, color: theme.ink, fontSize: 15, paddingVertical: 0 },
  dot: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  banner: { height: 72 },
  bannerButton: { position: 'absolute', right: 8, top: 8, borderRadius: 22, backgroundColor: 'rgba(15,16,18,0.45)' },
  hash: { color: theme.muted, fontSize: 20, width: 20, textAlign: 'center' },
});
