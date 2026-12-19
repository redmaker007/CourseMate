import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMobileApi } from '../src/auth/api.ts';
import { createAuth } from '../src/auth/session.ts';
import { studentRequest } from '../src/student/api.ts';
import { createCourses } from '../src/student/courses-api.ts';
import { createFriends } from '../src/student/friends-api.ts';
import { compareId, createChat } from '../src/student/chat-api.ts';
import { createConversation } from '../src/student/conversation.ts';
import { createReporting } from '../src/student/reporting.ts';

const member = {
  userId: 'member', email: 'student@example.edu', homeSchoolId: 'example', currentSchoolId: 'example', onboardingComplete: true,
};
const credentials = { accessToken: 'access-one', refreshToken: 'refresh-one', tokenType: 'bearer', expiresAt: 2000000000 };
const loadedMember = (context = member) => Response.json({ status: 'ok', member: context });
type Answer = (request: Request, path: string) => Response | Promise<Response>;

async function client(answer: Answer) {
  const api = createMobileApi('https://test.example.edu', async (input, options) => {
    const request = new Request(input, options);
    const path = new URL(request.url).pathname.replace('/api/mobile/v1', '');
    return answer(request, path);
  });
  let value: string | null = JSON.stringify({ mode: 'active', session: credentials });
  const auth = createAuth(api, {
    read: async () => value,
    write: async next => { value = next; },
    clear: async () => { value = null; },
  });
  await auth.restore();
  assert.equal(auth.snapshot().phase, 'signedIn');
  return { api, auth, request: studentRequest(api, auth) };
}

test('课程列表和搜索以服务端分页为准，加退课只发送空对象', async () => {
  let joined = false;
  const detailScopes: (string | null)[] = [];
  const course = { id: 'course-one', code: 'CS 400', title: 'Programming III', term: '2026-fall' };
  const { request } = await client(async (http, path) => {
    assert.equal(http.headers.get('authorization'), 'Bearer access-one');
    switch (path) {
      case '/session': return loadedMember();
      case '/courses': {
        assert.equal(new URL(http.url).searchParams.get('scope'), 'archived');
        return Response.json({ status: 'ok', schoolId: 'example', currentTerm: null, courses: [], page: { nextOffset: null } });
      }
      case '/courses/search':
        assert.equal(new URL(http.url).searchParams.get('q'), 'CS 400');
        return Response.json({
          status: 'ok', schoolId: 'example', currentTerm: '2026-fall', courses: [
            { ...course, joined },
            { ...course, id: 'course-two', code: 'CS 401', joined, matchKind: 'code_suggestion' },
          ],
          page: { offset: 0, nextOffset: 50 },
        });
      case '/courses/course-one/join':
      case '/courses/course-one/leave':
        assert.equal(http.method, 'POST');
        assert.deepEqual(await http.json(), {});
        joined = path.endsWith('/join');
        return Response.json({ status: joined ? 'joined' : 'left' });
      case '/courses/course-one': {
        detailScopes.push(new URL(http.url).searchParams.get('scope'));
        return Response.json({
          status: 'ok', course: { ...course, archived: false, canJoin: !joined, canLeave: joined, joined, conversationId: joined ? 'group-one' : null },
        });
      }
      default: throw Error('Unexpected route ' + path);
    }
  });
  const courses = createCourses(request);
  assert.equal((await courses.list('archived', 0)).items.length, 0);
  const search = await courses.search(' CS 400 ', 0);
  assert.equal(search.next, 50);
  assert.deepEqual(search.items.map(row => [row.code, row.codeSuggestion]), [['CS 400', false], ['CS 401', true]]);
  await courses.membership('course-one', 'join');
  assert.equal((await courses.detail('course-one', 'current')).conversationId, 'group-one');
  await courses.membership('course-one', 'leave');
  const afterLeaving = await courses.detail('course-one');
  assert.equal(afterLeaving.conversationId, null);
  assert.equal(afterLeaving.info, null);
  assert.deepEqual(detailScopes, ['current', null]);
});

test('课程详情解析目录信息，课友名单解析关系并拒绝未知状态', async () => {
  let relationship = 'friend';
  const { request } = await client(async (_http, path) => {
    switch (path) {
      case '/session': return loadedMember();
      case '/courses/course-one': return Response.json({ status: 'ok', course: {
        id: 'course-one', code: 'CS 400', title: 'Programming III', term: '2026-fall', archived: false, joined: true,
        conversationId: 'group-one', canJoin: false, canLeave: true,
        info: { credits: '3', requisites: null, typicallyOffered: 'Fall', description: 'Intermediate programming.' },
      } });
      case '/courses/course-one/members': return Response.json({ status: 'ok', members: [
        { memberId: 'member', displayName: '我', avatarUrl: null, relationship: 'self', restriction: null, conversationId: null },
        { memberId: 'peer', displayName: '小林', avatarUrl: null, relationship, restriction: 'none', conversationId: 'chat-one' },
      ] });
      default: throw Error('Unexpected route ' + path);
    }
  });
  const courses = createCourses(request);
  assert.deepEqual((await courses.detail('course-one')).info,
    { credits: '3', requisites: null, typicallyOffered: 'Fall', description: 'Intermediate programming.' });
  const members = await courses.members('course-one');
  assert.deepEqual(members.map(item => [item.memberId, item.relationship, item.conversationId]),
    [['member', 'self', null], ['peer', 'friend', 'chat-one']]);
  relationship = 'stranger';
  await assert.rejects(courses.members('course-one'));
});

test('私聊状态带出对方成员 ID，课程群聊和旧服务端为 null', async () => {
  let kind = 'direct';
  let other: string | undefined = 'peer';
  const { request } = await client(async (_http, path) => {
    if (path === '/session') return loadedMember();
    return Response.json({ status: 'loaded', conversation: { conversationId: 'chat-one', kind, archived: false, sendStatus: 'allowed',
      lastReadMessageId: null, clearedThroughMessageId: null, latestMessageId: '0', ...(other === undefined ? {} : { otherMemberId: other }) } });
  });
  const chat = createChat(request);
  assert.equal((await chat.state('chat-one')).otherMemberId, 'peer');
  other = undefined;
  assert.equal((await chat.state('chat-one')).otherMemberId, null);
  kind = 'course'; other = 'peer';
  assert.equal((await chat.state('chat-one')).otherMemberId, null);
});

test('两段联想保留服务端顺序和标题，打开候选只读取当期课程详情', async () => {
  const requested: string[] = [];
  const first = { id: 'course-557a', code: 'COMP SCI 557A', title: 'Operating Systems Lab', matchKind: 'code_prefix' };
  const second = { id: 'course-567', code: 'COMP SCI 567', title: 'Computer Networks', matchKind: 'code_suggestion' };
  const { request } = await client((http, path) => {
    if (path === '/session') return loadedMember();
    assert.equal(http.headers.get('authorization'), 'Bearer access-one');
    assert.equal(http.method, 'GET');
    const params = new URL(http.url).searchParams;
    const scope = { status: 'ok', schoolId: 'example', currentTerm: '2026-fall' };
    requested.push(path + '?' + params.toString());
    if (path === '/courses/suggestions') {
      if (params.get('q') === 'CO') return Response.json({ ...scope, stage: 'subject', suggestions: [
        { code: 'COMP SCI', matchKind: 'subject_prefix' },
      ] });
      if (params.get('q') === 'cs557') return Response.json({ ...scope, stage: 'course', suggestions: [first, second] });
      return Response.json({ ...scope, stage: 'course', suggestions: [] });
    }
    assert.equal(path, '/courses/course-567');
    assert.equal(params.get('scope'), 'current');
    return Response.json({ status: 'ok', course: {
      ...second, term: '2026-fall', archived: false, joined: false, canJoin: true, canLeave: false, conversationId: null,
    } });
  });
  const courses = createCourses(request);
  assert.deepEqual(await courses.suggest(' CO '), { schoolId: 'example', currentTerm: '2026-fall', stage: 'subject',
    suggestions: [{ code: 'COMP SCI', matchKind: 'subject_prefix' }],
  });
  const result = await courses.suggest('cs557');
  assert.equal(result.stage, 'course');
  assert.deepEqual(result.suggestions, [first, second]);
  assert.deepEqual((await courses.suggest('cs0099')).suggestions, []);
  assert.equal((await courses.detail(second.id, 'current')).canJoin, true);
  assert.deepEqual(requested, ['/courses/suggestions?q=CO', '/courses/suggestions?q=cs557', '/courses/suggestions?q=cs0099', '/courses/course-567?scope=current']);
});

test('重新核验学校后，先前学校迟到的建议不能进入新会话', async () => {
  const started = Promise.withResolvers<void>();
  const old = Promise.withResolvers<Response>();
  let currentSchoolId = member.currentSchoolId;
  const { api, auth, request } = await client((_http, path) => {
    if (path === '/session') return loadedMember({ ...member, currentSchoolId });
    assert.equal(path, '/courses/suggestions');
    if (currentSchoolId === member.currentSchoolId) {
      started.resolve();
      return old.promise;
    }
    return Response.json({ status: 'ok', schoolId: currentSchoolId, currentTerm: '2026-fall', stage: 'subject',
      suggestions: [{ code: 'EECS', matchKind: 'subject_alias' }],
    });
  });
  const pending = createCourses(request).suggest('CS');
  await started.promise;
  currentSchoolId = 'other-school';
  await auth.restore();
  const actual = await createCourses(studentRequest(api, auth)).suggest('CS');
  assert.equal(actual.schoolId, currentSchoolId);
  old.resolve(Response.json({ status: 'ok', schoolId: member.currentSchoolId, currentTerm: '2026-fall', stage: 'subject',
    suggestions: [{ code: 'COMP SCI', matchKind: 'subject_alias' }],
  }));
  await assert.rejects(pending, { message: 'authentication_required' });
});

test('建议响应错误时不把残缺课程当成可打开的候选', async () => {
  const { request } = await client((_http, path) => path === '/session' ? loadedMember() : Response.json({
    status: 'ok', schoolId: 'example', currentTerm: '2026-fall', stage: 'course',
    suggestions: [{ code: 'COMP SCI 537', matchKind: 'exact_code' }],
  }));
  await assert.rejects(createCourses(request).suggest('cs537'), { message: 'invalid_response' });
});

test('并发业务请求遇到过期令牌时共享一次刷新，并按新会话重试', async () => {
  let refreshCount = 0;
  const { request } = await client((http, path) => {
    if (path === '/session') return loadedMember();
    if (path === '/auth/refresh') {
      refreshCount += 1;
      return Response.json({ status: 'refreshed', session: { ...credentials, accessToken: 'access-two' } });
    }
    if (http.headers.get('authorization') !== 'Bearer access-two') {
      return Response.json({ status: 'access_token_invalid' }, { status: 401 });
    }
    return Response.json({ status: 'ok' });
  });
  await Promise.all([request('/courses', 'ok'), request('/courses/search', 'ok')]);
  assert.equal(refreshCount, 1);
});

test('旧令牌迟到的失效结果通过当前令牌确认，保留有效的新会话', async () => {
  let release: (response: Response) => void = () => {};
  let start: () => void = () => {};
  const delayed = new Promise<Response>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { start = resolve; });
  const memberChecks: string[] = [];
  const { auth, request } = await client((http, path) => {
    const token = http.headers.get('authorization') ?? '';
    if (path === '/session') {
      memberChecks.push(token);
      return loadedMember();
    }
    if (path === '/auth/refresh') {
      return Response.json({ status: 'refreshed', session: { ...credentials, accessToken: 'access-two' } });
    }
    if (path === '/courses') {
      start();
      return delayed;
    }
    return token === 'Bearer access-one'
      ? Response.json({ status: 'access_token_invalid' }, { status: 401 })
      : Response.json({ status: 'ok' });
  });
  const old = request('/courses', 'ok');
  await started;
  await request('/friends', 'ok');
  release(Response.json({ status: 'reverification_required' }, { status: 401 }));
  await assert.rejects(old, { message: 'reverification_required' });
  assert.equal(auth.snapshot().phase, 'signedIn');
  assert.deepEqual(memberChecks, ['Bearer access-one', 'Bearer access-two', 'Bearer access-two']);
});

test('退出完成后拒绝较早发起的业务结果', async () => {
  let settle: (response: Response) => void = () => {};
  let signalStarted: () => void = () => {};
  const started = new Promise<void>(resolve => { signalStarted = resolve; });
  const response = new Promise<Response>(resolve => { settle = resolve; });
  const { auth, request } = await client((_http, path) => {
    if (path === '/session') return loadedMember();
    if (path === '/auth/sign-out') return Response.json({ status: 'signed_out' });
    signalStarted();
    return response;
  });
  const pending = request('/courses', 'ok');
  await started;
  await auth.signOut();
  settle(Response.json({ status: 'ok', courses: ['old-account'] }));
  await assert.rejects(pending, { message: 'authentication_required' });
});

test('旧页面的后续请求不能使用重新登录后的会话', async () => {
  let calls = 0;
  const { auth, request } = await client((_http, path) => {
    if (path === '/session') return loadedMember();
    if (path === '/auth/sign-out') return Response.json({ status: 'signed_out' });
    if (path === '/auth/password-sign-in') return Response.json({
      status: 'signed_in', member: { ...member, userId: 'other' }, session: credentials,
    });
    calls += 1;
    return Response.json({ status: 'ok' });
  });
  await auth.signOut();
  await auth.passwordSignIn('other@example.edu', 'example-password');
  assert.equal(auth.snapshot().phase, 'signedIn');
  await assert.rejects(request('/courses', 'ok'), { message: 'authentication_required' });
  assert.equal(calls, 0);
});

test('好友查找以 POST 保留邮箱隐私，申请字段错误由服务端提供', async () => {
  const { request } = await client(async (http, path) => {
    if (path === '/session') return loadedMember();
    assert.equal(http.method, 'POST');
    assert.equal(new URL(http.url).search, '');
    if (path === '/friends/search') {
      assert.deepEqual(await http.json(), { email: 'other@example.edu' });
      return Response.json({ status: 'found', member: { memberId: 'peer', displayName: '同学',
        major: null, sharedCourses: [], blockStatus: 'none', incomingRequestId: null, relationship: 'none' } });
    }
    assert.equal(path, '/friend-requests');
    assert.deepEqual(await http.json(), { memberId: 'peer', message: '一起学习' });
    return Response.json({ status: 'invalid', fieldErrors: { message: '附言不可用' } }, { status: 400 });
  });
  const friends = createFriends(request);
  const found = await friends.search(' other@example.edu ');
  assert.equal(found.relationship, 'none');
  assert.equal('email' in found, false);
  await assert.rejects(friends.invite(found.memberId, '一起学习'), { fieldErrors: { message: '附言不可用' } });
});

test('接受已有申请采用服务器结果，屏蔽和解除拉黑提交布尔值', async () => {
  const { request } = await client(async (http, path) => {
    if (path === '/session') return loadedMember();
    if (path === '/friend-requests/request-one/respond') {
      assert.deepEqual(await http.json(), { decision: 'reject' });
      return Response.json({ status: 'accepted', conversationId: 'direct-one' });
    }
    if (path === '/friends/peer/hide') {
      assert.deepEqual(await http.json(), { hidden: true });
      return Response.json({ status: 'saved' });
    }
    assert.equal(path, '/friends/peer/block');
    assert.deepEqual(await http.json(), { blocked: false });
    return Response.json({ status: 'cleared' });
  });
  const friends = createFriends(request);
  assert.deepEqual(await friends.respond('request-one', 'reject'), { accepted: true, conversationId: 'direct-one' });
  await friends.hide('peer', true);
  await friends.block('peer', false);
});

function chatRow(id: string, body = '消息', senderId = 'peer', clientMessageId: string | null = null) {
  return { id, body, senderId, clientMessageId, conversationId: 'chat-one', senderDisplayName: '同学', createdAt: '2026-10-25T00:00:00Z' };
}

function conversationState(latest: string, cleared: string | null = null) {
  return Response.json({ status: 'loaded', conversation: { conversationId: 'chat-one', kind: 'direct',
    archived: false, sendStatus: 'allowed', lastReadMessageId: null, clearedThroughMessageId: cleared, latestMessageId: latest } });
}

test('举报保留长消息 ID，准确传递目标和服务器回执，其他原因必须有说明', async () => {
  const sent: unknown[] = [];
  const receipt = '12345678-1234-1234-1234-123456789abc';
  const { request } = await client(async (http, path) => {
    if (path === '/session') return loadedMember();
    assert.equal(path, '/reports');
    assert.equal(http.method, 'POST');
    sent.push(await http.json());
    return sent.length === 1 ? Response.json({ status: 'created', reportId: receipt }, { status: 201 })
      : Response.json({ status: 'already_pending', reportId: receipt });
  });
  const submit = createReporting(request);
  const target = { type: 'message', id: '9007199254740993', label: '课程群中的消息' } as const;
  await assert.rejects(submit(target, 'other', '  '), { status: 'invalid_details' });
  assert.deepEqual(await submit(target, 'harassment', ' 说明 '), { id: receipt, alreadyPending: false });
  assert.deepEqual(await submit(target, 'spam', ''), { id: receipt, alreadyPending: true });
  assert.deepEqual(sent, [
    { targetType: 'message', targetId: '9007199254740993', reason: 'harassment', details: '说明' },
    { targetType: 'message', targetId: '9007199254740993', reason: 'spam', details: null },
  ]);
});

function messagesReply(http: Request, messages: ReturnType<typeof chatRow>[], nextCursor: string | null = null) {
  const params = new URL(http.url).searchParams;
  return Response.json({ status: 'loaded', messages, page: {
    direction: params.has('after') ? 'after' : 'before', nextCursor, through: params.get('through'),
  } });
}

test('发送超时后重新订阅会话并用同一 UUID 手动重试，回执不重复加入正文', async () => {
  const submissions: string[] = [];
  const { request } = await client(async (http, path) => {
    if (path === '/session') return loadedMember();
    if (path === '/conversations/chat-one') return conversationState('0');
    if (http.method === 'GET') return messagesReply(http, []);
    assert.equal(path, '/conversations/chat-one/messages');
    const input = await http.json();
    submissions.push(input.clientMessageId);
    if (submissions.length === 1) return Response.json({ status: 'temporarily_unavailable' }, { status: 503 });
    return Response.json({ status: 'sent', message: chatRow('9007199254740993', input.body, member.userId, input.clientMessageId) });
  });
  let generated = 0;
  const thread = createConversation(createChat(request), 'chat-one', member.userId, () => 'key-' + ++generated);
  const leave = thread.subscribe(() => {});
  await thread.recheck();
  thread.updateDraft('重试同一次发送');
  await thread.send();
  assert.equal(thread.snapshot().draft, '重试同一次发送');
  leave();
  const close = thread.subscribe(() => {});
  await thread.recheck();
  await thread.send();
  assert.deepEqual(submissions, ['key-1', 'key-1']);
  assert.deepEqual(thread.snapshot().messages.map(item => item.id), ['9007199254740993']);
  assert.equal(thread.snapshot().draft, '');
  close();
});

test('收到 422 时保留草稿与提示，编辑后才生成新 UUID', async () => {
  const submissions: string[] = [];
  let cleared: string | null = null;
  const { request } = await client(async (http, path) => {
    if (path === '/session') return loadedMember();
    if (path === '/conversations/chat-one') return conversationState('0', cleared);
    if (http.method === 'GET') return messagesReply(http, []);
    const input = await http.json();
    submissions.push(input.clientMessageId);
    if (submissions.length === 1) return Response.json({ status: 'content_rejected' }, { status: 422 });
    return Response.json({ status: 'sent_not_visible', conversationId: 'chat-one', messageId: '9007199254740994', clientMessageId: input.clientMessageId });
  });
  let generated = 0;
  const thread = createConversation(createChat(request), 'chat-one', member.userId, () => 'key-' + ++generated);
  await thread.recheck();
  thread.updateDraft('初始草稿');
  await thread.send();
  cleared = '9';
  await thread.recheck();
  assert.equal(thread.snapshot().draft, '初始草稿');
  assert.equal(thread.snapshot().sendError, '内容包含不允许的词语，请修改后再发送');
  await thread.send();
  assert.equal(submissions.length, 1);
  thread.updateDraft('已修改');
  await thread.send();
  assert.deepEqual(submissions, ['key-1', 'key-2']);
  assert.deepEqual(thread.snapshot().messages, []);
});

test('完整对账使用大页补拉，打开会话仍只读取最近一页', async () => {
  const limits: string[] = [];
  const { request } = await client(async (http, path) => {
    if (path === '/session') return loadedMember();
    if (path === '/conversations/chat-one') return conversationState('10');
    if (path.endsWith('/reconcile')) return Response.json({
      status: 'reconciled', conversationId: 'chat-one', messages: [chatRow('10')], removedMessageIds: [],
    });
    limits.push(new URL(http.url).searchParams.get('limit')!);
    return messagesReply(http, [chatRow('10')]);
  });
  const thread = createConversation(createChat(request), 'chat-one', member.userId, () => 'new-id');
  assert.equal(await thread.recheck(), true);
  assert.equal(await thread.recheck(), true);
  assert.deepEqual(limits, ['50', '200']);
});

test('补拉补齐较小的迟提交 ID，删除对账和个人清除不复活正文', async () => {
  const removed = '9007199254740994';
  const late = '9007199254740995';
  const latest = '9007199254740996';
  const old = '9007199254740993';
  let visible = [chatRow(old), chatRow(removed), chatRow(latest)];
  let cleared: string | null = null;
  const { request } = await client(async (http, path) => {
    if (path === '/session') return loadedMember();
    if (path === '/conversations/chat-one') return conversationState(cleared ? '0' : latest, cleared);
    if (path.endsWith('/clear')) {
      assert.deepEqual(await http.json(), { throughMessageId: latest });
      cleared = latest;
      visible = [];
      return Response.json({ status: 'updated' });
    }
    if (path.endsWith('/reconcile')) {
      const ids: string[] = (await http.json()).messageIds;
      return Response.json({ status: 'reconciled', conversationId: 'chat-one',
        messages: visible.filter(item => ids.includes(item.id)),
        removedMessageIds: ids.filter(id => !visible.some(item => item.id === id)),
      });
    }
    const params = new URL(http.url).searchParams;
    const before = params.get('before');
    const after = params.get('after');
    if (before) return messagesReply(http, visible.filter(item => compareId(item.id, before) < 0));
    if (after) return messagesReply(http, visible.filter(item => compareId(item.id, after) > 0));
    return messagesReply(http, visible.slice(-2), visible.length > 2 ? removed : null);
  });
  const thread = createConversation(createChat(request), 'chat-one', member.userId, () => 'new-id');
  await thread.recheck();
  assert.equal(thread.snapshot().hasOlder, true);
  await thread.older();
  assert.deepEqual(thread.snapshot().messages.map(item => item.id), [old, removed, latest]);
  visible = [chatRow(old), chatRow(late), chatRow(latest)];
  await thread.recheck();
  assert.deepEqual(thread.snapshot().messages.map(item => item.id), [old, late, latest]);
  await thread.clear();
  await thread.recheck();
  assert.deepEqual(thread.snapshot().messages, []);
});

test('会话权限被撤销时隐藏旧内容并停止写入', async () => {
  let allowed = true;
  const { request } = await client((http, path) => {
    if (path === '/session') return loadedMember();
    if (path === '/conversations/chat-one') return allowed ? conversationState('9')
      : Response.json({ status: 'not_available' }, { status: 404 });
    assert.equal(http.method, 'GET');
    return messagesReply(http, [chatRow('9')]);
  });
  const thread = createConversation(createChat(request), 'chat-one', member.userId, () => 'new-id');
  await thread.recheck();
  allowed = false;
  await thread.recheck();
  assert.equal(thread.snapshot().connection, 'denied');
  assert.equal(thread.snapshot().access, null);
});

test('轮询进行中也接受清除及强制对账，清除使用确认当时的游标', async () => {
  let release: (response: Response) => void = () => {};
  let calls = 0;
  const cleared: string[] = [];
  const delayed = new Promise<Response>(resolve => { release = resolve; });
  const { request } = await client(async (http, path) => {
    if (path === '/session') return loadedMember();
    if (path === '/conversations/chat-one') {
      calls += 1;
      if (calls === 2) return delayed;
      return conversationState(calls === 1 ? '9' : '10', cleared.at(-1) ?? null);
    }
    if (path.endsWith('/clear')) {
      cleared.push((await http.json()).throughMessageId);
      return Response.json({ status: 'updated' });
    }
    if (path.endsWith('/reconcile')) return Response.json({
      status: 'reconciled', conversationId: 'chat-one', messages: [], removedMessageIds: [],
    });
    const after = new URL(http.url).searchParams.get('after');
    return messagesReply(http, after ? [] : [chatRow('9')]);
  });
  const thread = createConversation(createChat(request), 'chat-one', member.userId, () => 'new-id');
  await thread.recheck();
  const poll = thread.poll(false);
  const clear = thread.clear();
  const recheck = thread.recheck();
  release(conversationState('10'));
  await Promise.all([poll, clear, recheck]);
  assert.deepEqual(cleared, ['9']);
  assert.equal(calls, 4);
  assert.equal(thread.snapshot().busy, false);
});
