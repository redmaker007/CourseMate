import { MobileApiError, type Json, type MobileApi } from '../auth/api.ts';
import type { Auth } from '../auth/session.ts';

export function studentRequest(api: MobileApi, auth: Auth) {
  const generation = auth.memberScope();
  return (path: string, status: string | readonly string[], body?: Json) => auth.withMember(
    token => api.request(path, status, { method: body ? 'POST' : undefined, body, accessToken: token }),
    generation,
  );
}

export type StudentRequest = ReturnType<typeof studentRequest>;
export type Page<T> = { items: T[]; next: number | null; scope: string };

export function invalid(): never {
  throw new MobileApiError('invalid_response');
}

export function record(value: unknown): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return invalid();
  return value as Json;
}

export function string(value: unknown): string {
  if (typeof value !== 'string') return invalid();
  return value;
}

export function optionalString(value: unknown): string | null {
  return value === null ? null : string(value);
}

export function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') return invalid();
  return value;
}

export function oneOf<T extends string>(value: unknown, options: readonly T[]): T {
  const match = options.find(option => option === value);
  return match ?? invalid();
}

export function array<T>(value: unknown, convert: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) return invalid();
  return value.map(convert);
}

export function page<T>(data: Json, key: string, convert: (item: unknown) => T, suffix = ''): Page<T> {
  const result = record(data.page);
  const next = result.nextOffset;
  if (next !== null && (typeof next !== 'number' || !Number.isSafeInteger(next) || next <= 0 ||
      next > 999999 || typeof result.offset !== 'number' || next <= result.offset)) return invalid();
  return { items: array(data[key], convert), next, scope: string(data.schoolId) + suffix };
}

export function query(values: Record<string, string | number | undefined>) {
  const parts = Object.entries(values).flatMap(([key, value]) =>
    value === undefined ? [] : [encodeURIComponent(key) + '=' + encodeURIComponent(value)],
  );
  return parts.length ? '?' + parts.join('&') : '';
}

export const pathId = (id: string) => encodeURIComponent(id);

export function messageFor(error: unknown) {
  if (error instanceof MobileApiError) {
    switch (error.status) {
      case 'not_available':
      case 'not_friends': return '该内容当前不可访问。请刷新后再试。';
      case 'rate_limited': return '操作过于频繁，请稍后再试。';
      case 'blocked': return '当前关系不允许这项操作。';
      case 'not_allowed':
      case 'not_recipient': return '当前没有权限执行这项操作。';
      case 'already_friends': return '你们已经是好友。';
      case 'already_pending': return '已有待处理的申请。';
      case 'incoming_request': return '对方先发来了申请，请到申请列表处理。';
      case 'expired': return '申请已过期。';
      case 'invalid':
      case 'invalid_target':
      case 'invalid_request': return '请检查输入后再试。';
    }
  }
  return '暂时无法连接 CourseMate，请稍后重试。';
}
