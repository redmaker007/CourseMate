import type { ReactNode } from 'react';
import { ActivityIndicator, Animated, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePulse } from './motion';

// 深色取值与网页版 globals.css 一致，见 docs/design/ios/README.md 的“设计变量”。
export const theme = {
  rail: '#0f1012',
  panel: '#1c1d21',
  chat: '#16171a',
  card: '#232428',
  raised: '#2e3036',
  line: '#2a2c31',
  lineStrong: '#33353b',
  ink: '#f3f4f6',
  soft: '#d1d5db',
  muted: '#9ca3af',
  brand: '#4f46e5',
  link: '#a5b4fc',
  badge: '#ef4444',
  alert: '#fca5a5',
  danger: '#f87171',
};

/** 独立的整页（登录、资料、举报等），深色卡片居中，内容可滚动。 */
export function Screen({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) {
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.page}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        <View style={styles.layout}>
          <View style={styles.brand}><Text style={styles.mark}>CM</Text><Text style={styles.brandText}>CourseMate</Text></View>
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            {detail ? <Text style={styles.muted}>{detail}</Text> : null}
            {children}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** 带返回按钮的顶栏，用于主界面里的二级页面。 */
export function Header({ title, subtitle, back, backLabel = '返回', right }: {
  title: string; subtitle?: string; back?: () => void; backLabel?: string; right?: ReactNode;
}) {
  return <View style={styles.header}>
    {back ? <IconButton label={backLabel} glyph="‹" onPress={back} large /> : null}
    <View style={styles.headerText}>
      <Text accessibilityRole="header" numberOfLines={1} style={styles.headerTitle}>{title}</Text>
      {subtitle ? <Text numberOfLines={1} style={styles.small}>{subtitle}</Text> : null}
    </View>
    {right}
  </View>;
}

/** 可滚动的内容页。全屏时自己留出安全区；放在主界面面板里（embedded）时由外层处理。 */
export function Page({ header, children, embedded }: { header: ReactNode; children: ReactNode; embedded?: boolean }) {
  const insets = useSafeAreaInsets();
  return <KeyboardAvoidingView behavior="padding" style={[styles.fill, { paddingTop: embedded ? 0 : insets.top, backgroundColor: theme.panel }]}>
    {header}
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.pageBody, styles.padded,
      { paddingBottom: embedded ? 24 : 24 + insets.bottom }]}>{children}</ScrollView>
  </KeyboardAvoidingView>;
}

export function Action({ label, onPress, disabled, secondary, danger }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean; danger?: boolean;
}) {
  return <Pressable
    accessibilityRole="button"
    accessibilityState={{ disabled: !!disabled }}
    disabled={disabled}
    onPress={onPress}
    style={({ pressed }) => [styles.action, secondary && styles.secondary, danger && styles.dangerAction, (pressed || disabled) && styles.dim]}
  >
    <Text style={[styles.actionText, secondary && styles.secondaryText, danger && styles.dangerText]}>{label}</Text>
  </Pressable>;
}

export function IconButton({ label, glyph, onPress, disabled, large }: {
  label: string; glyph: string; onPress: () => void; disabled?: boolean; large?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}
    disabled={disabled} onPress={onPress} hitSlop={6}
    style={({ pressed }) => [styles.icon, (pressed || disabled) && styles.dim]}>
    <Text style={[styles.iconGlyph, large && styles.iconLarge]}>{glyph}</Text>
  </Pressable>;
}

/** 列表行：左侧头像或图标，中间标题和说明，右侧角标或附注。 */
export function Row({ title, titleLines = 1, detail, detailLines = 2, leading, trailing, onPress, disabled, strong, label }: {
  title: string; titleLines?: number; detail?: string; detailLines?: number; leading?: ReactNode; trailing?: ReactNode; onPress?: () => void;
  disabled?: boolean; strong?: boolean; label?: string;
}) {
  const body = <>
    {leading}
    <View style={styles.rowText}>
      <Text numberOfLines={titleLines} style={[styles.rowTitle, strong && styles.bold]}>{title}</Text>
      {detail ? <Text numberOfLines={detailLines} style={styles.small}>{detail}</Text> : null}
    </View>
    {trailing}
  </>;
  if (!onPress) return <View style={styles.row}>{body}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}
    disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.row, styles.rowCard, (pressed || disabled) && styles.dim]}>
    {body}
  </Pressable>;
}

export function Section({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={styles.section}>{children}</Text>;
}

export function Avatar({ name, color = theme.link, size = 32 }: { name: string; color?: string; size?: number }) {
  const initial = Array.from(name.trim())[0] ?? '?';
  return <View accessible={false} style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }]}>
    <Text style={[styles.avatarText, { fontSize: Math.round(size * 0.4) }]}>{initial.toUpperCase()}</Text>
  </View>;
}

export function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return <View style={styles.badge}><Text style={styles.badgeText}>{count > 99 ? '99+' : count}</Text></View>;
}

/** 分段切换，用于同一页里的几个列表。 */
export function Segments<T extends string>({ value, options, onChange }: {
  value: T; options: Record<T, string>; onChange: (value: T) => void;
}) {
  return <View accessibilityRole="tablist" style={styles.segments}>
    {(Object.keys(options) as T[]).map(key => <Pressable key={key} accessibilityRole="tab"
      accessibilityState={{ selected: key === value }} onPress={() => onChange(key)}
      style={[styles.segment, key === value && styles.segmentOn]}>
      <Text numberOfLines={1} style={[styles.segmentText, key === value && styles.segmentTextOn]}>{options[key]}</Text>
    </Pressable>)}
  </View>;
}

export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput {...props} accessibilityLabel={label} placeholderTextColor={theme.muted} keyboardAppearance="dark"
      style={[styles.input, error && styles.invalid]} />
    {error ? <Notice error>{error}</Notice> : null}
  </View>;
}

export function Notice({ children, error, selectable }: { children: ReactNode; error?: boolean; selectable?: boolean }) {
  return <Text selectable={selectable} accessibilityRole={error ? 'alert' : undefined}
    style={error ? styles.error : styles.muted}>{children}</Text>;
}

/** 列表首次读取时的占位行，代替转圈，避免内容出现时整页跳动。 */
export function SkeletonRows({ count = 4, avatar }: { count?: number; avatar?: boolean }) {
  const opacity = usePulse();
  return <Animated.View accessible accessibilityLabel="正在读取" style={[styles.pageBody, { opacity }]}>
    {Array.from({ length: count }, (_, index) => <View key={index} style={[styles.row, styles.rowCard]}>
      {avatar ? <View style={[styles.skeleton, styles.skeletonAvatar]} /> : <View style={[styles.skeleton, styles.skeletonDot]} />}
      <View style={styles.rowText}>
        <View style={[styles.skeleton, styles.skeletonLine, { width: `${70 - (index % 3) * 12}%` }]} />
        <View style={[styles.skeleton, styles.skeletonShort]} />
      </View>
    </View>)}
  </Animated.View>;
}

export function Loading() {
  return <ActivityIndicator accessibilityLabel="正在读取" color={theme.link} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { flex: 1, backgroundColor: theme.rail },
  scroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 30 },
  layout: { width: '100%', maxWidth: 440, gap: 18 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 },
  mark: { color: '#ffffff', backgroundColor: theme.brand, borderRadius: 12, overflow: 'hidden', padding: 9, fontSize: 14, fontWeight: '800' },
  brandText: { fontSize: 19, color: theme.ink, fontWeight: '800', flexShrink: 1 },
  card: { backgroundColor: theme.panel, borderColor: theme.line, borderWidth: 1, padding: 20, borderRadius: 16, gap: 14 },
  title: { fontSize: 26, fontWeight: '800', color: theme.ink },
  muted: { color: theme.muted, fontSize: 15 },
  small: { color: theme.muted, fontSize: 13 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 56, paddingHorizontal: 8,
    borderBottomWidth: 1, borderBottomColor: theme.line },
  headerText: { flex: 1, minWidth: 0, paddingHorizontal: 6 },
  headerTitle: { color: theme.ink, fontSize: 18, fontWeight: '800' },
  pageBody: { gap: 10 },
  padded: { padding: 12 },
  field: { gap: 7 },
  label: { color: theme.soft, fontSize: 14, fontWeight: '600' },
  input: { color: theme.ink, fontSize: 17, backgroundColor: theme.rail, borderWidth: 1, borderColor: theme.lineStrong,
    borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, minHeight: 46 },
  invalid: { borderColor: theme.danger },
  error: { color: theme.alert, fontSize: 15 },
  action: { backgroundColor: theme.brand, minHeight: 46, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11 },
  actionText: { color: '#ffffff', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  secondary: { backgroundColor: theme.card },
  secondaryText: { color: theme.ink },
  dangerAction: { backgroundColor: theme.card, borderWidth: 1, borderColor: '#7f1d1d' },
  dangerText: { color: theme.danger },
  dim: { opacity: 0.55 },
  icon: { minWidth: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  iconGlyph: { color: theme.soft, fontSize: 20, fontWeight: '700' },
  iconLarge: { fontSize: 32, fontWeight: '400', marginTop: -4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 10, paddingVertical: 8 },
  rowCard: { backgroundColor: theme.card, borderRadius: 12 },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: theme.ink, fontSize: 15, fontWeight: '600' },
  bold: { fontWeight: '800' },
  section: { color: theme.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.7, paddingTop: 10, paddingHorizontal: 4 },
  avatar: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  avatarText: { color: theme.rail, fontWeight: '800' },
  badge: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: theme.badge, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#ffffff', fontSize: 11, fontWeight: '800' },
  segments: { flexDirection: 'row', backgroundColor: theme.rail, borderRadius: 10, padding: 3, gap: 3 },
  segment: { flex: 1, minHeight: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  segmentOn: { backgroundColor: theme.raised },
  segmentText: { color: theme.muted, fontSize: 13, fontWeight: '700' },
  segmentTextOn: { color: theme.ink },
  skeleton: { backgroundColor: theme.raised, borderRadius: 6 },
  skeletonAvatar: { width: 32, height: 32, borderRadius: 16 },
  skeletonDot: { width: 10, height: 10, borderRadius: 5 },
  skeletonLine: { height: 14 },
  skeletonShort: { height: 11, width: '40%', marginTop: 4 },
});
