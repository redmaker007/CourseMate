import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Action, Avatar, IconButton, Loading, Notice, Page, Row, Section, Segments, SkeletonRows, theme } from '../ui';
import { messageFor } from './api';
import type { Classmate, CourseDetail, CourseSuggestions, CoursesApi } from './courses-api';
import { courseColor, personColor } from './course-style';
import { useResume } from './lifecycle';
import { usePage } from './resource';

export type OpenChat = (id: string, title: string, subtitle?: string, memberId?: string) => void;
export type CourseRow = {
  id: string; code: string; title: string; term: string; joined?: boolean; memberCount?: number; codeSuggestion?: boolean;
};
type OpenCourse = (id: string, scope?: 'current') => void;
type PageList<T> = ReturnType<typeof usePage<T>>;
const courseKey = (item: CourseRow) => item.id;

/** 课程页里与好友相关的动作，由外层接到好友接口和页面导航。 */
export type ClassmateActions = {
  invite: (memberId: string, message: string) => Promise<void>;
  openProfile: (memberId: string) => void;
  openInvitations: () => void;
};

function Dot({ color }: { color: string }) {
  return <View style={[styles.dot, { backgroundColor: color }]} />;
}

function CourseRows({ list, colorOf, select, empty, fullTitle = false }: {
  list: PageList<CourseRow>; colorOf: (id: string) => string; select: (id: string) => void; empty: string; fullTitle?: boolean;
}) {
  return <>
    {list.error ? <Notice error>{list.error}</Notice> : null}
    {list.busy && !list.items.length ? <SkeletonRows /> : null}
    {!list.busy && !list.error && !list.items.length ? <Notice>{empty}</Notice> : null}
    {list.items.map(course => <Row key={course.id} label={course.code + ' ' + course.title + (course.codeSuggestion ? '，课号建议' : '')} onPress={() => select(course.id)}
      leading={<Dot color={colorOf(course.id)} />} title={course.code + '  ' + course.title} titleLines={fullTitle ? 0 : 1}
      detail={[course.term, course.joined ? '已加入' : '', course.codeSuggestion ? '课号建议' : '',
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
  return <CourseRows list={list} colorOf={colorOf} select={select} fullTitle={!!phrase} empty={phrase ? '没有匹配的课程。' : '还没有归档课程。'} />;
}

/** 课表首页：搜课入口 + 已加入课程。joined 由外层持有，课程栏共用同一份数据。 */
export function CoursesHome({ api, joined, select, focusSearch }: {
  api: CoursesApi; joined: PageList<CourseRow>; select: OpenCourse; focusSearch: number;
}) {
  const [scope, setScope] = useState<'current' | 'archived'>('current');
  const [input, setInput] = useState('');
  const [phrase, setPhrase] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestions, setSuggestions] = useState<CourseSuggestions | 'failed' | null>(null);
  const search = useRef<ComponentRef<typeof TextInput>>(null);
  const moveCaretToEnd = useRef(false);
  const suggestionGeneration = useRef(0);
  const suggestionQuery = showSuggestions && input.trim() ? input : '';
  useEffect(() => { if (focusSearch) search.current?.focus(); }, [focusSearch]);

  useEffect(() => {
    if (!suggestionQuery) return;
    const attempt = suggestionGeneration.current;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const result = await api.suggest(suggestionQuery);
        // 请求层在成员会话作用域变化时拒绝旧响应，仍在前台时以最新有效查询的学校为准。
        if (active && attempt === suggestionGeneration.current) setSuggestions(result);
      } catch {
        if (active && attempt === suggestionGeneration.current) setSuggestions('failed');
      }
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [api, suggestionQuery]);

  useLayoutEffect(() => {
    if (!moveCaretToEnd.current) return;
    moveCaretToEnd.current = false;
    search.current?.setSelection(input.length, input.length);
  }, [input]);

  function closeSuggestions() {
    suggestionGeneration.current += 1;
    setShowSuggestions(false);
    setSuggestions(null);
  }

  function fillSubject(code: string) {
    const filled = code + ' ';
    closeSuggestions();
    if (filled === input) search.current?.setSelection(input.length, input.length);
    else {
      moveCaretToEnd.current = true;
      setInput(filled);
    }
  }

  function openSuggestion(id: string) {
    closeSuggestions();
    Keyboard.dismiss();
    select(id, 'current');
  }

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
      <TextInput ref={search} value={input} maxLength={120} returnKeyType="search" autoCorrect={false}
        accessibilityLabel="搜索课号或课程名称" placeholder="搜索课号，加入课程群" placeholderTextColor={theme.muted}
        keyboardAppearance="dark" style={styles.searchInput}
        onChangeText={value => {
          suggestionGeneration.current += 1;
          moveCaretToEnd.current = false;
          setInput(value);
          setSuggestions(null);
          setShowSuggestions(true);
        }}
        onFocus={() => setShowSuggestions(true)} onBlur={closeSuggestions}
        onSubmitEditing={() => { closeSuggestions(); setPhrase(input.trim()); }} />
      {input ? <Pressable accessibilityRole="button" accessibilityLabel="清除搜索" hitSlop={8}
        onPress={() => { closeSuggestions(); setInput(''); setPhrase(''); }}><Text style={styles.searchIcon}>✕</Text></Pressable> : null}
    </View>
    {suggestionQuery ? <>
      {suggestions === 'failed' ? <Notice error>暂时无法加载建议，仍可提交搜索。</Notice>
        : !suggestions ? <Notice>正在加载建议…</Notice>
          : !suggestions.suggestions.length ? <Notice>没有候选。</Notice> : null}
      {suggestions && suggestions !== 'failed' && suggestions.stage === 'subject'
        ? suggestions.suggestions.map(({ code }) => <Row key={code} label={code} title={code} onPress={() => fillSubject(code)} />)
        : null}
      {suggestions && suggestions !== 'failed' && suggestions.stage === 'course'
        ? suggestions.suggestions.map(({ id, code, title, matchKind }) => {
          const detail = title + (matchKind === 'code_suggestion' ? ' · 课号建议' : '');
          return <Row key={id} title={code} detail={detail} detailLines={0} label={code + ' · ' + detail}
            onPress={() => openSuggestion(id)} />;
        })
        : null}
    </> : null}
    {phrase ? <>
      <Section>搜索结果</Section>
      <OtherCourses key={'search:' + phrase} api={api} phrase={phrase} colorOf={colorOf} select={id => select(id, 'current')} />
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

/** 课程目录里的学分、先修与简介。只是参考：目录没有这门课时不显示；简介默认收起。 */
function CourseInfo({ info }: { info: NonNullable<CourseDetail['info']> }) {
  const [open, setOpen] = useState(false);
  const facts = [info.credits ? info.credits + ' 学分' : '', info.typicallyOffered ? '通常开课：' + info.typicallyOffered : '']
    .filter(Boolean).join(' · ');
  return <View style={styles.info}>
    {facts ? <Text style={styles.sub}>{facts}</Text> : null}
    {info.requisites ? <Text style={styles.sub}>先修：{info.requisites}</Text> : null}
    {info.description ? <>
      <Text selectable numberOfLines={open ? undefined : 3} style={styles.description}>{info.description}</Text>
      <Pressable accessibilityRole="button" onPress={() => setOpen(value => !value)} hitSlop={8}>
        <Text style={styles.more}>{open ? '收起' : '展开全部'}</Text>
      </Pressable>
    </> : null}
  </View>;
}

const relationshipLabel: Record<Classmate['relationship'], string> = {
  self: '我', unavailable: '', none: '', outgoing_request: '已申请', incoming_request: '对方已申请', friend: '好友',
};

/** 同课同学：名单与网页课程页同源，只有课程成员能看到。 */
function Classmates({ api, id, actions }: { api: CoursesApi; id: string; actions: ClassmateActions }) {
  const [members, setMembers] = useState<Classmate[] | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    api.members(id).then(result => { if (active) { setMembers(result); setError(''); } },
      problem => { if (active) setError(messageFor(problem)); });
    return () => { active = false; };
  }, [api, id, version]);
  useResume(() => setVersion(value => value + 1));

  function invite(member: Classmate) {
    Alert.prompt('加 ' + member.displayName + ' 为好友', '写一句附言，对方会在好友申请里看到。', [
      { text: '取消', style: 'cancel' },
      { text: '发送', onPress: (text?: string) => {
        const message = (text ?? '').trim();
        if (!message) { Alert.alert('请写一句附言'); return; }
        setPending(member.memberId);
        actions.invite(member.memberId, message).then(
          () => setVersion(value => value + 1),
          problem => Alert.alert('发送失败', messageFor(problem)),
        ).finally(() => setPending(null));
      } },
    ], 'plain-text');
  }

  const others = members?.filter(item => item.relationship !== 'self') ?? [];
  return <>
    <Section>{'同课同学' + (members ? ' · ' + members.length : '')}</Section>
    {error ? <Notice error>{error}</Notice> : null}
    {!members && !error ? <SkeletonRows avatar count={3} /> : null}
    {members && !others.length ? <Notice>还没有其他同学加入，邀请同学一起来吧。</Notice> : null}
    {others.map(item => {
      const label = item.restriction === 'blocked' ? '已限制' : relationshipLabel[item.relationship];
      const leading = <Avatar name={item.displayName} color={personColor(item.displayName)} />;
      if (item.relationship === 'friend') return <Row key={item.memberId} title={item.displayName} leading={leading}
        trailing={<Text style={styles.tag}>{label}</Text>} onPress={() => actions.openProfile(item.memberId)}
        label={item.displayName + '，好友，查看资料'} />;
      if (item.relationship === 'incoming_request') return <Row key={item.memberId} title={item.displayName} leading={leading}
        trailing={<Text style={styles.link}>{label}</Text>} onPress={actions.openInvitations}
        label={item.displayName + '，对方已申请加你好友，去处理'} />;
      const canInvite = item.relationship === 'none' && item.restriction === 'none';
      return <Row key={item.memberId} title={item.displayName} leading={leading}
        trailing={canInvite ? <IconButton label={'加 ' + item.displayName + ' 为好友'} glyph="＋"
          disabled={pending !== null} onPress={() => invite(item)} /> : label ? <Text style={styles.tag}>{label}</Text> : null} />;
    })}
  </>;
}

/** 单门课程：课程色横幅、课程群聊入口、加入 / 退出。 */
export function CourseHome({ api, id, scope, color, openChat, changed, actions }: {
  api: CoursesApi; id: string; scope?: 'current'; color: string; openChat: OpenChat; changed: () => void; actions: ClassmateActions;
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
      const result = await api.detail(id, scope);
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
  }, [api, id, scope, changed]);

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
      {course.info ? <>
        <Section>课程简介</Section>
        <CourseInfo info={course.info} />
      </> : null}
      {course.joined ? <Classmates key={course.id} api={api} id={course.id} actions={actions} /> : null}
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
  info: { gap: 4, paddingHorizontal: 4 },
  description: { color: theme.ink, fontSize: 14, lineHeight: 20, marginTop: 2 },
  more: { color: theme.link, fontSize: 13, fontWeight: '600' },
  tag: { color: theme.muted, fontSize: 12, paddingRight: 6 },
  link: { color: theme.link, fontSize: 12, fontWeight: '700', paddingRight: 6 },
});
