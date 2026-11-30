import type { ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

const theme = {
  brand: '#4338CA',
  canvas: '#F4F5FA',
  paper: '#FFFFFF',
  border: '#D7D9E5',
  ink: '#20203A',
  muted: '#54576F',
  alert: '#982B3A',
};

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

export function Action({ label, onPress, disabled, secondary }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  return <Pressable
    accessibilityRole="button"
    accessibilityState={{ disabled: !!disabled }}
    disabled={disabled}
    onPress={onPress}
    style={({ pressed }) => [styles.action, secondary && styles.secondary, (pressed || disabled) && styles.dim]}
  >
    <Text style={[styles.actionText, secondary && styles.secondaryText]}>{label}</Text>
  </Pressable>;
}

export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput {...props} accessibilityLabel={label} placeholderTextColor={theme.muted} style={[styles.input, error && styles.invalid]} />
    {error ? <Notice error>{error}</Notice> : null}
  </View>;
}

export function Notice({ children, error, selectable }: { children: ReactNode; error?: boolean; selectable?: boolean }) {
  return <Text selectable={selectable} accessibilityRole={error ? 'alert' : undefined}
    style={error ? styles.error : styles.muted}>{children}</Text>;
}

export function Loading() {
  return <ActivityIndicator accessibilityLabel="正在读取会话" color={theme.brand} />;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.canvas },
  scroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 30 },
  layout: { width: '100%', maxWidth: 440, gap: 18 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 },
  mark: { color: theme.paper, backgroundColor: theme.brand, borderRadius: 11, overflow: 'hidden', padding: 9, fontSize: 14, fontWeight: '800' },
  brandText: { fontSize: 19, color: theme.ink, fontWeight: '800', flexShrink: 1 },
  card: { backgroundColor: theme.paper, borderColor: theme.border, borderWidth: 1, padding: 20, borderRadius: 20, gap: 16 },
  title: { fontSize: 27, fontWeight: '800', color: theme.ink },
  muted: { color: theme.muted, fontSize: 15 },
  field: { gap: 7 },
  label: { color: theme.ink, fontSize: 15, fontWeight: '600' },
  input: { color: theme.ink, fontSize: 17, borderWidth: 1, borderColor: theme.border, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 11, minHeight: 46 },
  invalid: { borderColor: theme.alert },
  error: { color: theme.alert, fontSize: 15 },
  action: { backgroundColor: theme.brand, minHeight: 46, borderRadius: 11, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11 },
  actionText: { color: theme.paper, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  secondary: { backgroundColor: '#EEF0FC' },
  secondaryText: { color: theme.brand },
  dim: { opacity: 0.6 },
});
