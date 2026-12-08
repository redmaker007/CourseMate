import type { ReactNode } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FadeIn, useToggle } from '../motion';
import { Badge, theme } from '../ui';
import { courseColor, shortCourseCode } from './course-style';

export const tabs = { courses: '课表', messages: '消息', me: '我', settings: '设置' } as const;
export type Tab = keyof typeof tabs;
const glyphs: Record<Tab, string> = { courses: '▦', messages: '✉', me: '◉', settings: '⚙' };

export type RailCourse = { id: string; code: string; title: string };

function RailIcon({ label, selected, unread, background, ink, onPress, children, dashed }: {
  label: string; selected?: boolean; unread?: boolean; background: string; ink: string; onPress: () => void;
  children: ReactNode; dashed?: boolean;
}) {
  // 选中时圆形变圆角方形、左侧指示条拉长，与网页课程栏的 150ms 过渡一致。
  const shape = useToggle(!!selected);
  const pill = useToggle(!!(selected || unread));
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!selected }}
    onPress={onPress} style={styles.railSlot}>
    <Animated.View style={[styles.pill, {
      height: shape.interpolate({ inputRange: [0, 1], outputRange: [unread ? 8 : 0, 36] }),
      opacity: pill,
    }]} />
    <Animated.View style={[styles.railIcon, { backgroundColor: background,
      borderRadius: shape.interpolate({ inputRange: [0, 1], outputRange: [24, 16] }) }, dashed && styles.dashed]}>
      {typeof children === 'string' ? <Text style={[styles.railText, { color: ink }]}>{children}</Text> : children}
    </Animated.View>
  </Pressable>;
}

/** 左侧课程栏 + 右侧内容面板 + 底部标签栏。聊天等全屏页面不经过这里。 */
export function Shell({ tab, courseId, courses, unread, children, openTab, openCourse, addCourse }: {
  tab: Tab; courseId: string | null; courses: RailCourse[]; unread: number; children: ReactNode;
  openTab: (tab: Tab) => void; openCourse: (id: string) => void; addCourse: () => void;
}) {
  const insets = useSafeAreaInsets();
  const home = tab === 'courses' && !courseId;
  return <View style={styles.root}>
    <View style={[styles.body, { paddingTop: insets.top }]}>
      <ScrollView style={styles.rail} contentContainerStyle={styles.railContent} showsVerticalScrollIndicator={false}>
        <RailIcon label="课表" selected={home} background={home ? theme.brand : theme.card} ink={home ? '#ffffff' : theme.soft}
          onPress={() => openTab('courses')}>{glyphs.courses}</RailIcon>
        <RailIcon label={unread ? `消息，${unread} 条未读` : '消息'} selected={tab === 'messages'}
          background={tab === 'messages' ? theme.brand : theme.card} ink={tab === 'messages' ? '#ffffff' : theme.soft}
          onPress={() => openTab('messages')}>
          <Text style={[styles.railText, styles.railGlyph, { color: tab === 'messages' ? '#ffffff' : theme.soft }]}>{glyphs.messages}</Text>
          {unread ? <View style={styles.railBadge}><Badge count={unread} /></View> : null}
        </RailIcon>
        <View style={styles.divider} />
        {courses.map((course, index) => {
          const color = courseColor(index);
          return <RailIcon key={course.id} label={course.code + ' ' + course.title} selected={courseId === course.id}
            background={color.bg} ink={color.ink} onPress={() => openCourse(course.id)}>
            {shortCourseCode(course.code).replace(' ', '\n')}
          </RailIcon>;
        })}
        <RailIcon label="添加课程" background="transparent" ink="#34d399" dashed onPress={addCourse}>
          <Text style={[styles.railText, styles.plus]}>+</Text>
        </RailIcon>
      </ScrollView>
      <View style={styles.panel}><FadeIn key={tab + ':' + (courseId ?? '')}>{children}</FadeIn></View>
    </View>
    <View accessibilityRole="tablist" style={[styles.tabBar, { paddingBottom: Math.max(8, insets.bottom) }]}>
      {(Object.keys(tabs) as Tab[]).map(item => {
        const active = item === tab;
        return <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: active }}
          accessibilityLabel={item === 'messages' && unread ? `${tabs[item]}，${unread} 条未读` : tabs[item]}
          onPress={() => openTab(item)} style={styles.tab}>
          <Text style={[styles.tabGlyph, active && styles.tabActive]}>{glyphs[item]}</Text>
          <Text style={[styles.tabLabel, active && styles.tabActive]}>{tabs[item]}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.rail },
  body: { flex: 1, flexDirection: 'row', minHeight: 0 },
  rail: { width: 72, flexGrow: 0, flexShrink: 0 },
  railContent: { alignItems: 'center', gap: 10, paddingTop: 6, paddingBottom: 16 },
  railSlot: { width: 72, height: 48, alignItems: 'center', justifyContent: 'center' },
  railIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  dashed: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#4b5060' },
  railText: { fontSize: 10, fontWeight: '800', lineHeight: 11, textAlign: 'center' },
  railGlyph: { fontSize: 20, lineHeight: 24 },
  plus: { color: '#34d399', fontSize: 24, lineHeight: 26, fontWeight: '500' },
  railBadge: { position: 'absolute', right: -6, bottom: -6, borderRadius: 13, borderWidth: 3, borderColor: theme.rail },
  pill: { position: 'absolute', left: 0, width: 4, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: theme.ink },
  divider: { width: 32, height: 2, borderRadius: 1, backgroundColor: theme.lineStrong },
  panel: { flex: 1, minWidth: 0, backgroundColor: theme.panel, borderTopLeftRadius: 16, overflow: 'hidden' },
  tabBar: { flexDirection: 'row', paddingTop: 8, paddingHorizontal: 12, backgroundColor: theme.rail, borderTopWidth: 1, borderTopColor: '#23252a' },
  tab: { flex: 1, alignItems: 'center', gap: 3, minHeight: 44 },
  tabGlyph: { color: theme.muted, fontSize: 20, lineHeight: 24 },
  tabLabel: { color: theme.muted, fontSize: 11, fontWeight: '600' },
  tabActive: { color: theme.ink },
});
