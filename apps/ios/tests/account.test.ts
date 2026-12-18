import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMobileApi } from '../src/auth/api.ts';
import { createAuth } from '../src/auth/session.ts';

const member = { userId: 'member-one', email: 'student@example.edu', homeSchoolId: 'example',
  currentSchoolId: 'example', onboardingComplete: true };
const until = 2000000000;
const token = 'header.' + Buffer.from(JSON.stringify({ sub: member.userId })).toString('base64url') + '.signature';
const session = { accessToken: token, refreshToken: 'refresh-fixture', expiresAt: until, tokenType: 'bearer' };
const receipt = 'a'.repeat(43);
const nextReceipt = 'b'.repeat(43);
const json = (status: string, data = {}, code = 200) => Response.json({ status, ...data }, { status: code });
const codeSent = (receiptToken = receipt) => json('code_sent', { challengeToken: 'signed-fixture', receiptToken, expiresAt: until });
const restoredMember = () => json('ok', { member });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(settle => { resolve = settle; });
  return { resolve, promise };
}

function fixture(handler: (path: string, request: Request) => Response | Promise<Response>, initial: string | null = null) {
  let value = initial;
  const requests: string[] = [];
  const storage = {
    read: async () => value,
    write: async (saved: string) => { value = saved; },
    clear: async () => { value = null; },
  };
  const api = createMobileApi('https://test.example.edu', async (input, options) => {
    const request = new Request(input, options);
    const path = new URL(request.url).pathname.replace('/api/mobile/v1', '');
    requests.push(path);
    return handler(path, request);
  });
  return { api, storage, auth: createAuth(api, storage), requests };
}

for (const method of ['otp', 'password'] as const) {
  test('停用登录 ' + method + ' 只保留退出或注销可用的受限会话', async () => {
    const { auth, api, storage, requests } = fixture((path, request) => {
      if (path === '/auth/verify-code' || path === '/auth/password-sign-in') return json('account_suspended', { session }, 403);
      assert.equal(request.headers.get('authorization'), 'Bearer ' + token);
      if (path === '/account/deletion/challenge') return codeSent();
      assert.equal(path, '/auth/sign-out');
      return json('signed_out');
    });
    await auth.restore();
    if (method === 'otp') await auth.verifyCode('context', '123456');
    else await auth.passwordSignIn('student@example.edu', 'fixture-password');
    assert.equal(auth.snapshot().phase, 'suspended');
    const reopened = createAuth(api, storage);
    await reopened.restore();
    assert.equal(reopened.snapshot().phase, 'suspended');
    await assert.rejects(reopened.withMember(api.profile), { status: 'authentication_required' });
    assert.equal((await reopened.deletionCode()).receiptToken, receipt);
    await reopened.signOut();
    assert.equal(await storage.read(), null);
    assert.equal(requests.length, 3);
  });
}

test('任一业务接口明确停用后废弃旧账号作用域', async () => {
  const { auth, api, storage } = fixture(path => {
    if (path === '/session') return restoredMember();
    assert.equal(path, '/profile');
    return json('account_suspended', {}, 403);
  }, JSON.stringify({ mode: 'active', session }));
  await auth.restore();
  const oldScope = auth.memberScope();
  await assert.rejects(auth.withMember(api.profile), { status: 'account_suspended' });
  assert.equal(auth.snapshot().phase, 'suspended');
  assert.notEqual(auth.memberScope(), oldScope);
  assert.equal(JSON.parse((await storage.read())!).mode, 'suspended');
});

test('停用会话本地过期后退出，不向服务端反复提交旧凭据', async () => {
  const { api, storage, requests } = fixture(() => json('temporarily_unavailable', {}, 503),
    JSON.stringify({ mode: 'suspended', session }));
  let now = (until - 1) * 1000;
  const auth = createAuth(api, storage, () => now);
  await auth.restore();
  assert.equal(auth.snapshot().phase, 'suspended');
  now = until * 1000;
  await auth.signOut();
  assert.equal(auth.snapshot().phase, 'signedOut');
  assert.equal(await storage.read(), null);
  assert.deepEqual(requests, []);
});

test('旧业务请求迟到的明确停用优先于新令牌和临时复验故障', async () => {
  const sent = deferred<void>();
  const reply = deferred<Response>();
  let failMember = false;
  const next = { ...session, accessToken: 'new-access', refreshToken: 'new-refresh' };
  const { auth, api, storage } = fixture(async path => {
    if (path === '/session') return failMember ? json('temporarily_unavailable', {}, 503) : restoredMember();
    if (path === '/account/password') return json('password_set', { session: next });
    sent.resolve();
    return reply.promise;
  }, JSON.stringify({ mode: 'active', session }));
  await auth.restore();
  const work = assert.rejects(auth.withMember(api.profile), { status: 'account_suspended' });
  await sent.promise;
  await auth.changePassword('context', '123456', 'fixture-password');
  failMember = true;
  reply.resolve(json('account_suspended', {}, 403));
  await work;
  assert.equal(auth.snapshot().phase, 'suspended');
  assert.deepEqual(JSON.parse((await storage.read())!).session, next);
});

test('并发改密码失败不会吞掉已经收到的明确停用响应', async () => {
  const started = deferred<void>();
  const changing = deferred<void>();
  const report = deferred<Response>();
  const password = deferred<Response>();
  const { auth, api } = fixture(path => {
    if (path === '/session') return restoredMember();
    if (path === '/account/password') { changing.resolve(); return password.promise; }
    started.resolve();
    return report.promise;
  }, JSON.stringify({ mode: 'active', session }));
  await auth.restore();
  const checking = assert.rejects(auth.withMember(api.profile), { status: 'account_suspended' });
  await started.promise;
  const update = assert.rejects(auth.changePassword('context', '123456', 'fixture-password'), { status: 'temporarily_unavailable' });
  await changing.promise;
  report.resolve(json('account_suspended', {}, 403));
  password.resolve(json('temporarily_unavailable', {}, 503));
  await Promise.all([checking, update]);
  assert.equal(auth.snapshot().phase, 'suspended');
});

test('密码设置按 PUT 提交，收到新会话后以新凭据复验成员', async () => {
  const next = { ...session, accessToken: 'new-access', refreshToken: 'new-refresh' };
  const { auth, api, storage } = fixture(async (path, request) => {
    if (path === '/session') return restoredMember();
    assert.equal(path, '/account/password');
    if (request.method === 'GET') {
      assert.equal(request.headers.get('authorization'), 'Bearer new-access');
      return json('ok', { passwordSet: true });
    }
    assert.equal(request.method, 'PUT');
    assert.deepEqual(await request.json(), { context: 'context', code: '123456', password: 'fixture-password' });
    return json('password_set', { session: next });
  }, JSON.stringify({ mode: 'active', session }));
  await auth.restore();
  await auth.changePassword('context', '123456', 'fixture-password');
  assert.deepEqual(JSON.parse((await storage.read())!).session, next);
  assert.equal(await auth.withMember(api.passwordStatus), true);
});

test('修改资料沿用字段错误，读取当前资料保留现有字段', async () => {
  const { auth, api } = fixture(async (path, request) => {
    if (path === '/session') return restoredMember();
    if (request.method === 'PATCH') {
      assert.deepEqual(await request.json(), { displayName: '不可用名称', major: 'CS', gradYear: '2029' });
      return json('invalid', { fieldErrors: { displayName: '请修改名称。' } }, 400);
    }
    return json('ok', { profile: { displayName: '同学', major: 'CS', gradYear: 2029, avatarUrl: null } });
  }, JSON.stringify({ mode: 'active', session }));
  await auth.restore();
  assert.deepEqual(await auth.withMember(api.profile), { displayName: '同学', major: 'CS', gradYear: '2029', avatarUrl: null });
  await assert.rejects(auth.withMember(token => api.saveProfile(token, { displayName: '不可用名称', major: 'CS', gradYear: '2029' })),
    { status: 'invalid', fieldErrors: { displayName: '请修改名称。' } });
});

test('注销响应未知时回执已落盘、重启保持锁定、收到确认后清理', async () => {
  let completed = false;
  const { auth, api, storage } = fixture(async (path, request) => {
    if (path === '/session') return restoredMember();
    if (path.endsWith('/challenge')) return codeSent();
    if (path.endsWith('/status')) {
      assert.equal(request.headers.get('authorization'), null);
      assert.deepEqual(await request.json(), { receiptToken: receipt });
      return json(completed ? 'completed' : 'not_completed');
    }
    assert.deepEqual(JSON.parse((await storage.read())!).receipts, [receipt]);
    assert.deepEqual(await request.json(), { challengeToken: 'signed-fixture', receiptToken: receipt, code: '123456', confirmation: 'DELETE' });
    throw Error('simulated connection failure');
  }, JSON.stringify({ mode: 'active', session }));
  await auth.restore();
  await assert.rejects(auth.submitDeletion(await auth.deletionCode(), '123456'), { status: 'temporarily_unavailable' });
  assert.equal(auth.snapshot().phase, 'deleting');
  const restarted = createAuth(api, storage);
  await restarted.restore();
  await assert.rejects(restarted.withMember(api.profile), { status: 'authentication_required' });
  assert.equal(restarted.snapshot().phase, 'deleting');
  completed = true;
  await restarted.checkDeletion();
  assert.deepEqual(restarted.snapshot(), { phase: 'signedOut', reason: 'deletion_completed', busy: false });
  assert.equal(await storage.read(), null);
});

test('注销遇提前失效的令牌时查询原回执、保留恢复入口，单次确认不重发删除', async () => {
  const { auth, requests, storage } = fixture(path => {
    if (path === '/session') return restoredMember();
    if (path.endsWith('/challenge')) return codeSent();
    if (path.endsWith('/status')) return json('not_completed');
    return json('access_token_invalid', {}, 401);
  }, JSON.stringify({ mode: 'active', session }));
  await auth.restore();
  const challenge = await auth.deletionCode();
  await assert.rejects(auth.submitDeletion(challenge, '123456'), { status: 'access_token_invalid' });
  assert.deepEqual(requests.slice(-2), ['/account/deletion', '/account/deletion/status']);
  assert.deepEqual(JSON.parse((await storage.read())!).receipts, [receipt]);
  auth.openDeletionLogin();
  assert.equal(auth.snapshot().phase, 'deletionLogin');
});

test('旧回执未确认时保留原回执，拒绝错误账号并接受原账号恢复', async () => {
  let wrongAccount = true;
  const { auth, storage } = fixture((path) => {
    if (path.endsWith('/status')) return json('not_completed');
    if (path.endsWith('/challenge')) return codeSent(nextReceipt);
    if (path.endsWith('/sign-out')) return json('signed_out');
    if (path.endsWith('/password-sign-in')) {
      return json('signed_in', { session, member: wrongAccount ? { ...member, userId: 'other-member' } : member });
    }
    return json('temporarily_unavailable', {}, 503);
  }, JSON.stringify({ mode: 'active', session, receipts: [receipt] }));
  await auth.restore();
  auth.openDeletionLogin();
  await assert.rejects(auth.passwordSignIn('wrong@example.edu', 'fixture-password'), { status: 'deletion_identity_mismatch' });
  assert.equal(auth.snapshot().phase, 'deletionLogin');
  wrongAccount = false;
  await auth.passwordSignIn(member.email, 'fixture-password');
  await assert.rejects(auth.submitDeletion(await auth.deletionCode(), '123456'), { status: 'temporarily_unavailable' });
  assert.deepEqual(JSON.parse((await storage.read())!).receipts, [receipt, nextReceipt]);
});
