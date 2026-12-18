// 课程栏的缩写和配色规则，与网页版 src/features/shell/navigation.ts 保持一致。

const palette = [
  { bg: '#6366f1', ink: '#ffffff' },
  { bg: '#38bdf8', ink: '#0c1a26' },
  { bg: '#34d399', ink: '#062b1f' },
  { bg: '#fbbf24', ink: '#2a1d02' },
  { bg: '#fb7185', ink: '#2b0a12' },
  { bg: '#a78bfa', ink: '#1a0f33' },
  { bg: '#2dd4bf', ink: '#04201c' },
  { bg: '#fb923c', ink: '#2b1405' },
] as const;

/** 课号缩写：`PSYCH 202` → `PSYC 202`；没有空格时取前 6 个字符。 */
export function shortCourseCode(code: string): string {
  const parts = code.trim().split(/\s+/);
  if (parts.length < 2) return code.trim().slice(0, 6);
  return `${(parts[0] ?? '').slice(0, 4).toUpperCase()} ${parts[parts.length - 1] ?? ''}`;
}

/** 第 index 门已加入课程的颜色，8 色循环；index 无效时用第一种。 */
export function courseColor(index: number) {
  return palette[Number.isSafeInteger(index) && index > 0 ? index % palette.length : 0] ?? palette[0];
}

/** 头像底色：同一个名字总是同一种颜色。 */
export function personColor(name: string): string {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 9973;
  return (palette[hash % palette.length] ?? palette[0]).bg;
}
