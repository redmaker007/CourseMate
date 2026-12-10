import type { ReactNode } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FadeIn, useToggle } from '../motion';
import { Badge, theme } from '../ui';

export const tabs = { courses: '课表', messages: '消息', me: '我', settings: '设置' } as const;
export type Tab = keyof typeof tabs;
const glyphs: Record<Tab, string> = { courses: '▦', messages: '✉', me: '◉', settings: '⚙' };

/** 左栏的一项：课程图标（课号缩写）或好友头像（名字首字）。 */
export type RailItem = {
  id: string; label: string; text: string; bg: string; ink: string; person?: boolean; selected?: boolean; unread?: number;
};
export type Rail = { items: RailItem[]; open: (id: string) => void; addLabel: string; add: () => void };

function RailIcon({ label, selected, unread, background, ink, onPress, children, dashed, person }: {
  label: string; selected?: boolean; unread?: number; background: string; ink: string; onPress: () => void;
  children: ReactNode; dashed?: boolean; person?: boolean;
}) {
  // 选中时圆形变圆角方形、左侧指示条拉长，与网页课程栏的 150ms 过渡一致；有未读时显示短指示条。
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
      {typeof children === 'string'
        ? <Text numberOfLines={2} style={[styles.railText, person && styles.personText, { color: ink }]}>{children}</Text> : children}
    </Animated.View>
    {unread ? <View style={styles.railBadge}><Badge count={unread} /></View> : null}
  </Pressable>;
}

/**
 * 左栏 + 右侧内容面板 + 底部标签栏。底栏负责切换“层”，左栏只放当前层的快速入口：
 * 课表层是已加入课程，消息层是最近私聊的好友；我 / 设置层不显示左栏。聊天等全屏页面不经过这里。
 */
export function Shell({ tab, panelKey, rail, unread, children, openTab }: {
  tab: Tab; panelKey: string; rail: Rail | null; unread: number; children: ReactNode; openTab: (tab: Tab) => void;
}) {
  const insets = useSafeAreaInsets();
  return <View style={styles.root}>
    <View style={[styles.body, { paddingTop: insets.top }]}>
      {rail ? <FadeIn key={tab} style={styles.rail}>
        <ScrollView contentContainerStyle={styles.railContent} showsVerticalScrollIndicator={false}>
          {rail.items.map(item => <RailIcon key={item.id} label={item.label} selected={item.selected} unread={item.unread}
            background={item.bg} ink={item.ink} person={item.person} onPress={() => rail.open(item.id)}>{item.text}</RailIcon>)}
          <RailIcon label={rail.addLabel} background="transparent" ink="#34d399" dashed onPress={rail.add}>
            <Text style={[styles.railText, styles.plus]}>+</Text>
          </RailIcon>
        </ScrollView>
      </FadeIn> : null}
      <View style={[styles.panel, !rail && styles.panelFull]}><FadeIn key={panelKey}>{children}</FadeIn></View>
    </View>
    <View accessibilityRole="tablist" style={[styles.tabBar, { paddingBottom: Math.max(8, insets.bottom) }]}>
      {(Object.keys(tabs) as Tab[]).map(item => {
        const active = item === tab;
        const badge = item === 'messages' ? unread : 0;
        return <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: active }}
          accessibilityLabel={badge ? `${tabs[item]}，${badge} 条未读` : tabs[item]}
          onPress={() => openTab(item)} style={styles.tab}>
          <View>
            <Text style={[styles.tabGlyph, active && styles.tabActive]}>{glyphs[item]}</Text>
            {badge ? <View style={styles.tabBadge}><Badge count={badge} /></View> : null}
          </View>
          <Text style={[styles.tabLabel, active && styles.tabActive]}>{tabs[item]}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.rail },
  body: { flex: 1, flexDirection: 'row', minHeight: 0 },
  rail: { width: 72, flex: 0, flexShrink: 0 },
  railContent: { alignItems: 'center', gap: 10, paddingTop: 6, paddingBottom: 16 },
  railSlot: { width: 72, height: 48, alignItems: 'center', justifyContent: 'center' },
  railIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  dashed: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#4b5060' },
  railText: { fontSize: 10, fontWeight: '800', lineHeight: 11, textAlign: 'center' },
  personText: { fontSize: 19, lineHeight: 22 },
  plus: { color: '#34d399', fontSize: 24, lineHeight: 26, fontWeight: '500' },
  railBadge: { position: 'absolute', right: 6, bottom: -4, borderRadius: 13, borderWidth: 3, borderColor: theme.rail },
  pill: { position: 'absolute', left: 0, width: 4, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: theme.ink },
  panel: { flex: 1, minWidth: 0, backgroundColor: theme.panel, borderTopLeftRadius: 16, overflow: 'hidden' },
  panelFull: { borderTopLeftRadius: 0 },
  tabBar: { flexDirection: 'row', paddingTop: 8, paddingHorizontal: 12, backgroundColor: theme.rail, borderTopWidth: 1, borderTopColor: '#23252a' },
  tab: { flex: 1, alignItems: 'center', gap: 3, minHeight: 44 },
  tabGlyph: { color: theme.muted, fontSize: 20, lineHeight: 24, textAlign: 'center' },
  tabBadge: { position: 'absolute', left: 14, top: -4 },
  tabLabel: { color: theme.muted, fontSize: 11, fontWeight: '600' },
  tabActive: { color: theme.ink },
});
