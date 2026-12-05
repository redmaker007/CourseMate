import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert } from 'react-native';

import { Action, Field, Notice, Screen } from '../ui';
import { messageFor } from './api';
import type { CourseDetail, CoursesApi } from './courses-api';
import { useResume } from './lifecycle';
import { usePage } from './resource';

export type OpenChat = (id: string, title: string) => void;
type CourseRow = {
  id: string; code: string; title: string; term: string; joined?: boolean; memberCount?: number;
};
const courseKey = (item: CourseRow) => item.id;

function CourseList({ api, scope, phrase, select }: {
  api: CoursesApi; scope: 'current' | 'archived'; phrase: string; select: (id: string) => void;
}) {
  const load = useCallback((offset: number) =>
    phrase ? api.search(phrase, offset) : api.list(scope, offset), [api, phrase, scope]);
  const list = usePage<CourseRow>(load, courseKey);
  return <>
    {list.error ? <Notice error>{list.error}</Notice> : null}
    {!list.busy && !list.error && !list.items.length ? <Notice>{phrase ? '没有匹配的课程。' : '这个分组还没有课程。'}</Notice> : null}
    {list.items.map(course => <Action key={course.id} secondary onPress={() => select(course.id)}
      label={[course.code, course.title, course.term, course.joined ? '已加入' : '',
        course.memberCount === undefined ? '' : course.memberCount + ' 位成员'].filter(Boolean).join(' · ')} />)}
    {list.hasMore ? <Action label="加载更多" secondary disabled={list.busy} onPress={list.more} /> : null}
    <Action label={list.busy ? '正在读取…' : '刷新课程'} secondary disabled={list.busy}
      onPress={() => { void list.reload(); }} />
  </>;
}

function Details({ api, id, close, openChat }: { api: CoursesApi; id: string; close: () => void; openChat: OpenChat }) {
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
  }, [api, id]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) return read(); });
    return () => { active = false; generation.current += 1; action.current = false; };
  }, [read]);
  useResume(() => { void read(); });

  return <Screen title={course ? course.code + ' · ' + course.title : '课程详情'}>
    <Action label="返回课表" secondary onPress={close} />
    {error ? <Notice error>{error}</Notice> : null}
    {course ? <>
      <Notice>{course.term} · {course.archived ? '已归档，只读' : course.joined ? '已加入' : '未加入'}</Notice>
      {course.canJoin ? <Action label="加入课程" disabled={working} onPress={() => { void read('join'); }} /> : null}
      {course.joined && course.conversationId ? <Action label="打开课程群聊" disabled={working}
        onPress={() => { if (course.conversationId) openChat(course.conversationId, course.code); }} /> : null}
      {course.canLeave ? <Action label="退出课程" secondary disabled={working} onPress={() => Alert.alert(
        '退出课程', '退出后将无法访问该课程的群聊。', [
          { text: '取消', style: 'cancel' },
          { text: '退出', style: 'destructive', onPress: () => { void read('leave'); } },
        ],
      )} /> : null}
    </> : null}
    <Action label={working ? '正在读取…' : '刷新详情'} secondary disabled={working} onPress={() => { void read(); }} />
  </Screen>;
}

export function Courses({ api, openChat, navigation }: { api: CoursesApi; openChat: OpenChat; navigation: ReactNode }) {
  const [scope, setScope] = useState<'current' | 'archived'>('current');
  const [input, setInput] = useState('');
  const [phrase, setPhrase] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  if (selected) return <Details key={selected} id={selected} api={api} openChat={openChat} close={() => setSelected(null)} />;
  return <Screen title={phrase ? '搜索课程' : '我的课程'}>
    {navigation}
    <Field label="课号或课程名称" value={input} maxLength={120} onChangeText={setInput} returnKeyType="search"
      onSubmitEditing={() => setPhrase(input.trim())} />
    <Action label="搜索" disabled={!input.trim()} onPress={() => setPhrase(input.trim())} />
    {phrase ? <Action label="返回我的课程" secondary onPress={() => { setPhrase(''); setInput(''); }} />
      : <Action label={scope === 'current' ? '查看归档课程' : '查看当前课程'} secondary
        onPress={() => setScope(scope === 'current' ? 'archived' : 'current')} />}
    <CourseList key={scope + ':' + phrase} scope={scope} phrase={phrase} api={api} select={setSelected} />
  </Screen>;
}
