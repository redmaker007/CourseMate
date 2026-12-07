import { useRef, useState } from 'react';
import { Modal } from 'react-native';

import { MobileApiError } from '../auth/api';
import { Action, Field, Notice, Screen } from '../ui';
import { messageFor } from './api';
import { reasons, type createReporting, type ReportReason, type ReportReceipt, type ReportTarget } from './reporting';

const errors: Record<string, string> = {
  invalid_reason: '请选择举报原因。',
  invalid_details: '请填写说明，最多 1000 个字符。选择“其他”时必须填写。',
  self_report: '不能举报自己的内容或资料。',
  not_available: '该内容不存在或当前无法举报。',
  invalid_target: '当前目标无法举报。',
  temporarily_unavailable: '暂时无法确认举报结果，请联网后手动重试。',
};

export function ReportModal({ target, report, close, priorReceipt }: {
  target: ReportTarget; report: ReturnType<typeof createReporting>; close: () => void; priorReceipt?: ReportReceipt;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Awaited<ReturnType<typeof report>> | null>(null);
  const inFlight = useRef(false);
  const length = Array.from(details.trim()).length;
  async function submit() {
    if (inFlight.current || receipt || !reason) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try { setReceipt(await report(target, reason, details)); }
    catch (problem) {
      setError(problem instanceof MobileApiError ? errors[problem.status] ?? messageFor(problem) : messageFor(problem));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return <Modal visible presentationStyle="pageSheet" onRequestClose={() => { if (!inFlight.current) close(); }}>
    <Screen title="举报" detail={target.label}>
      {receipt ? <>
        <Notice>{receipt.alreadyPending ? '该内容已有待处理举报，原举报仍然有效。' : '举报已提交，等待处理。'}</Notice>
        <Notice selectable>举报编号 {receipt.id}</Notice>
      </> : <>
        <Notice>举报不会自动拉黑或处罚对方。</Notice>
        {priorReceipt ? <Notice selectable>上次举报编号 {priorReceipt.id}</Notice> : null}
        {(Object.keys(reasons) as ReportReason[]).map(item =>
          <Action key={item} label={reasons[item] + (reason === item ? '（已选）' : '')} secondary={reason !== item}
            disabled={busy} onPress={() => setReason(item)} />)}
        <Field label={reason === 'other' ? '说明（必填）' : '说明（选填）'} multiline editable={!busy}
          value={details} onChangeText={setDetails} />
        {length > 1000 ? <Notice error>说明最多 1000 个字符。</Notice> : null}
        {error ? <Notice error>{error}</Notice> : null}
        <Action label={busy ? '正在提交…' : '提交举报'} disabled={busy || !reason || length > 1000 || (reason === 'other' && !length)}
          onPress={() => { void submit(); }} />
      </>}
      <Action label={receipt ? '完成' : '取消'} secondary disabled={busy} onPress={close} />
    </Screen>
  </Modal>;
}
