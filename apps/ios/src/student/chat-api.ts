import { array, boolean, invalid, oneOf, optionalString, page, pathId, query, record, string, type StudentRequest } from './api.ts';

const maxId = '9223372036854775807';
export const compareId = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

function position(value: unknown, zeroAllowed = true): string {
  const id = string(value);
  if ((!zeroAllowed || id !== '0') && (!/^[1-9]\d{0,18}$/.test(id) || compareId(id, maxId) > 0)) return invalid();
  return id;
}

function optionalPosition(value: unknown) {
  return value === null ? null : position(value);
}

function message(value: unknown, id: string) {
  const row = record(value);
  if (row.conversationId !== id) return invalid();
  return {
    id: position(row.id, false), clientMessageId: optionalString(row.clientMessageId)?.toLowerCase() ?? null,
    senderId: optionalString(row.senderId), senderDisplayName: string(row.senderDisplayName),
    body: string(row.body), createdAt: string(row.createdAt),
  };
}

function summary(value: unknown) {
  const row = record(value);
  return { id: string(row.conversationId), title: string(row.title), unreadCount: position(row.unreadCount) };
}

type Window = { before?: string; after?: string; through?: string };
type Change = 'read' | 'clear';

export function createChat(request: StudentRequest) {
  const route = (id: string) => '/conversations/' + pathId(id);
  return {
    async direct(scope: 'visible' | 'hidden', offset: number) {
      return page(await request('/conversations' + query({ kind: 'direct', scope, offset }), 'loaded'), 'conversations', summary);
    },
    async unread() {
      const counts = record((await request('/conversations/unread', 'loaded')).counts);
      return { visible: position(counts.visible), hidden: position(counts.hidden) };
    },
    async state(id: string) {
      const result = record((await request(route(id), 'loaded')).conversation);
      if (result.conversationId !== id) return invalid();
      return {
        kind: oneOf(result.kind, ['direct', 'course'] as const), archived: boolean(result.archived),
        sendStatus: oneOf(result.sendStatus, ['allowed', 'blocked', 'readonly'] as const),
        latest: position(result.latestMessageId), lastRead: optionalPosition(result.lastReadMessageId),
        cleared: optionalPosition(result.clearedThroughMessageId),
        // 私聊对方的成员 ID，用来显示资料卡与共同课程；课程群聊没有。
        otherMemberId: result.kind === 'direct' && result.otherMemberId != null ? string(result.otherMemberId) : null,
      };
    },
    async messages(id: string, window: Window = {}) {
      // 有固定上界的后台补拉使用接口允许的最大页，首次打开和手动翻页保持小页。
      const limit = window.through === undefined ? 50 : 200;
      const result = await request(route(id) + '/messages' + query({ ...window, limit }), 'loaded');
      const messages = array(result.messages, row => message(row, id));
      const pagination = record(result.page);
      const ascending = window.after !== undefined;
      if (pagination.direction !== (ascending ? 'after' : 'before') || pagination.through !== (window.through ?? null)) return invalid();
      const next = pagination.nextCursor === null ? null : position(pagination.nextCursor, false);
      for (const [index, item] of messages.entries()) {
        const previous = messages[index - 1];
        if ((previous && compareId(previous.id, item.id) >= 0) ||
            (window.before && compareId(item.id, window.before) >= 0) ||
            (window.after && compareId(item.id, window.after) <= 0) ||
            (window.through && compareId(item.id, window.through) > 0)) return invalid();
      }
      if (next !== null && next !== (ascending ? messages.at(-1)?.id : messages[0]?.id)) return invalid();
      return { messages, next };
    },
    async send(id: string, clientMessageId: string, body: string) {
      const result = await request(route(id) + '/messages', ['sent', 'sent_not_visible'], { clientMessageId, body });
      if (result.status === 'sent_not_visible') {
        if (result.conversationId !== id || result.clientMessageId !== clientMessageId) return invalid();
        position(result.messageId, false);
        return null;
      }
      const sent = message(result.message, id);
      if (sent.clientMessageId !== clientMessageId) return invalid();
      return sent;
    },
    async change(id: string, action: Change, throughMessageId: string) {
      await request(route(id) + '/' + action, 'updated', { throughMessageId });
    },
    async reconcile(id: string, messageIds: string[]) {
      const result = await request(route(id) + '/reconcile', 'reconciled', { messageIds });
      if (result.conversationId !== id) return invalid();
      const messages = array(result.messages, value => message(value, id));
      const removed = array(result.removedMessageIds, value => position(value, false));
      const outstanding = new Set(messageIds);
      for (const seen of [...messages.map(item => item.id), ...removed]) if (!outstanding.delete(seen)) return invalid();
      if (outstanding.size) return invalid();
      return { messages, removed };
    },
  };
}

export type ChatApi = ReturnType<typeof createChat>;
export type ChatState = Awaited<ReturnType<ChatApi['state']>>;
export type Message = Awaited<ReturnType<ChatApi['messages']>>['messages'][number];
export type DirectSummary = Awaited<ReturnType<ChatApi['direct']>>['items'][number];
