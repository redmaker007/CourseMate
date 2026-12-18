import { MobileApiError } from '../auth/api.ts';
import { messageFor } from './api.ts';
import { compareId, type ChatApi, type ChatState, type Message } from './chat-api.ts';

type Intent = { body: string; key: string; retryable: boolean };
type Connection = 'loading' | 'online' | 'stale' | 'denied';
type Snapshot = {
  connection: Connection; access: ChatState | null; busy: boolean; sending: boolean;
  messages: readonly Message[]; hasOlder: boolean; draft: string; failed: boolean;
  retryable: boolean; error: string; sendError: string; lastSync: number | null;
};

const greater = (left: string, right: string) => compareId(left, right) > 0 ? left : right;

export function createConversation(api: ChatApi, id: string, userId: string, uuid: () => string) {
  const listeners = new Set<() => void>();
  let coverage: string | null = null;
  let previousPage: string | null = null;
  let cleared = '0';
  let intent: Intent | null = null;
  let pending: Promise<boolean> | null = null;
  let recheck: Promise<boolean> | null = null;
  let state: Snapshot = {
    connection: 'loading', access: null, busy: false, sending: false, messages: [], hasOlder: false,
    draft: '', failed: false, retryable: true, error: '', sendError: '', lastSync: null,
  };

  function publish(change: Partial<Snapshot>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  function applyMessages(incoming: Message[], removed: string[] = []) {
    const rows = new Map(state.messages.map(item => [item.id, item]));
    for (const item of incoming) {
      if (compareId(item.id, cleared) <= 0) continue;
      rows.set(item.id, item);
      if (intent && item.senderId === userId && item.clientMessageId === intent.key) {
        intent = null;
        publish({ draft: '', failed: false, retryable: true, sendError: '' });
      }
    }
    for (const id of removed) rows.delete(id);
    const messages = [...rows.values()].filter(item => compareId(item.id, cleared) > 0)
      .sort((a, b) => compareId(a.id, b.id));
    publish({ messages });
  }

  function applyClear(through: string) {
    if (compareId(through, cleared) <= 0) return;
    cleared = through;
    if (coverage !== null) coverage = greater(coverage, cleared);
    if (previousPage !== null && compareId(previousPage, cleared) <= 0) previousPage = null;
    // 清除历史后保留草稿，旧发送请求必须先编辑才能重新提交。
    if (intent?.retryable) {
      intent.retryable = false;
      publish({ failed: true, retryable: false, sendError: '聊天记录已清除，请修改草稿后再发送。' });
    }
    applyMessages([]);
    publish({ hasOlder: previousPage !== null });
  }

  function pageBoundary(next: string | null, messages: Message[]) {
    previousPage = next;
    coverage = next && messages[0] ? greater(String(BigInt(messages[0].id) - 1n), cleared) : cleared;
    publish({ hasOlder: previousPage !== null });
  }

  async function scan(after: string, through: string) {
    if (compareId(after, through) >= 0) return;
    let cursor: string | null = after;
    while (cursor !== null) {
      const result = await api.messages(id, { after: cursor, through });
      applyMessages(result.messages);
      cursor = result.next;
    }
  }

  async function synchronize(full: boolean) {
    const initial = coverage === null;
    const access = await api.state(id);
    if (access.cleared) applyClear(access.cleared);
    publish({ access });
    if (coverage === null) {
      const result = await api.messages(id);
      applyMessages(result.messages);
      pageBoundary(result.next, result.messages);
    } else {
      if (full) {
        const saved = state.messages.map(item => item.id);
        for (let index = 0; index < saved.length; index += 200) {
          const result = await api.reconcile(id, saved.slice(index, index + 200));
          applyMessages(result.messages, result.removed);
        }
      }
      const boundary = full ? coverage : greater(state.messages.at(-1)?.id ?? coverage, cleared);
      await scan(boundary, access.latest);
    }
    publish({ connection: 'online', ...(full || initial ? { lastSync: Date.now() } : {}) });
  }

  function showError(error: unknown) {
    if (error instanceof MobileApiError && error.status === 'not_available') {
      publish({ connection: 'denied', access: null, error: messageFor(error) });
    } else {
      publish({ connection: state.connection === 'denied' ? 'denied' : 'stale', error: messageFor(error) });
    }
  }

  function run(operation: () => Promise<void>, { queue = false, sending = false } = {}) {
    if (pending && !queue) return Promise.resolve(false);
    const task = (pending ?? Promise.resolve()).then(async () => {
      publish({ sending, error: '', ...(sending ? { sendError: '' } : {}) });
      try {
        await operation();
        return true;
      } catch (error) {
        showError(error);
        return false;
      }
    }).finally(() => {
      if (pending === task) {
        pending = null;
        publish({ busy: false, sending: false });
      }
    });
    pending = task;
    publish({ busy: true, ...(sending ? { sending } : {}) });
    return task;
  }

  async function send() {
    const body = state.draft.trim();
    if (!body || Array.from(body).length > 4000 || state.connection !== 'online' ||
        state.access?.sendStatus !== 'allowed' || state.access.archived || !state.retryable) return;
    await run(async () => {
      intent ??= { body, key: uuid().toLowerCase(), retryable: true };
      const current = intent;
      try {
        const confirmed = await api.send(id, current.key, current.body);
        if (confirmed) applyMessages([confirmed]);
        intent = null;
        publish({ draft: '', failed: false, retryable: true });
      } catch (error) {
        const status = error instanceof MobileApiError ? error.status : '';
        if (status === 'content_rejected' || status === 'idempotency_conflict') {
          current.retryable = false;
          publish({ failed: true, retryable: false, sendError: status === 'content_rejected'
            ? '内容包含不允许的词语，请修改后再发送'
            : '发送记录与草稿不一致，请修改后再发送。' });
          return;
        }
        if (status === 'invalid_request' || status === 'invalid_body') {
          current.retryable = false;
          publish({ failed: true, retryable: false, sendError: '请检查消息后再发。' });
          return;
        }
        publish({ failed: true });
        if (status === 'not_allowed' || status === 'not_available') {
          if (status === 'not_allowed') {
            await synchronize(true);
            publish({ error: '当前会话不可发送新消息。' });
            return;
          }
          throw error;
        }
        if (status === 'rate_limited') {
          publish({ sendError: messageFor(error) });
          return;
        }
        throw error;
      }
    }, { sending: true });
  }

  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    recheck() {
      recheck ??= run(() => {
        recheck = null;
        return synchronize(true);
      }, { queue: true });
      return recheck;
    },
    poll: (full: boolean) => run(() => synchronize(full || state.connection !== 'online')),
    older: () => run(async () => {
      if (previousPage === null || state.connection !== 'online') return;
      const result = await api.messages(id, { before: previousPage });
      applyMessages(result.messages);
      pageBoundary(result.next, result.messages);
    }),
    updateDraft(value: string) {
      if (state.sending) return;
      if (intent && value.trim() !== intent.body) intent = null;
      publish({ draft: value, failed: !!intent && state.failed, retryable: intent?.retryable ?? true,
        sendError: intent ? state.sendError : '' });
    },
    send,
    markRead: () => run(async () => {
      const top = state.messages.at(-1)?.id;
      if (state.connection !== 'online' || state.access?.kind !== 'direct' || !top) return;
      if (compareId(top, state.access.lastRead ?? '0') <= 0) return;
      await api.change(id, 'read', top);
      await synchronize(false);
    }),
    clear() {
      if (state.connection !== 'online' || state.access?.kind !== 'direct') return;
      const top = greater(state.access.latest, state.messages.at(-1)?.id ?? '0');
      if (top === '0') return;
      return run(async () => {
        if (state.access?.kind !== 'direct' || compareId(top, cleared) <= 0) return;
        await api.change(id, 'clear', top);
        applyClear(top);
        await synchronize(true);
      }, { queue: true });
    },
  };
}

export type Conversation = ReturnType<typeof createConversation>;
