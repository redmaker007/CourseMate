import { MobileApiError } from '../auth/api.ts';
import type { StudentRequest } from './api.ts';

export const reasons = {
  harassment: '骚扰', spam: '垃圾信息', impersonation: '冒充',
  threat: '威胁', inappropriate: '不当内容', other: '其他',
} as const;
export type ReportReason = keyof typeof reasons;
export type ReportTarget = { type: 'profile' | 'friend_request' | 'message'; id: string; label: string };
export type OpenReport = (target: ReportTarget) => void;
export type ReportReceipt = { id: string; alreadyPending: boolean };

export function createReporting(request: StudentRequest) {
  return async function report(target: ReportTarget, reason: ReportReason, details: string): Promise<ReportReceipt> {
    const text = details.trim();
    if ((reason === 'other' && !text) || Array.from(text).length > 1000) throw new MobileApiError('invalid_details');
    const reply = await request('/reports', ['created', 'already_pending'], {
      targetType: target.type, targetId: target.id, reason, details: text || null,
    });
    if (typeof reply.reportId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(reply.reportId)) {
      throw new MobileApiError('invalid_response');
    }
    return { id: reply.reportId, alreadyPending: reply.status === 'already_pending' };
  };
}
