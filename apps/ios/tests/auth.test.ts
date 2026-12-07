import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createAuth } from '../src/auth/session.ts';
import { createMobileApi } from '../src/auth/api.ts';
import { readConfig } from '../src/config.ts';

const member = {
  userId: 'fixture-member',
  email: 'student@example.edu',
  homeSchoolId: 'example',
  currentSchoolId: 'example',
  onboardingComplete: false,
};
const session = {
  accessToken: 'access-fixture',
  refreshToken: 'refresh-fixture',
  expiresAt: 2000000000,
  tokenType: 'bearer',
};

function server(routes: Record<string, Response | ((request: Request) => Response | Promise<Response>)>) {
  return createMobileApi('https://test.example.edu', async (input, options) => {
    const request = new Request(input, options);
    const key = request.method + ' ' + new URL(request.url).pathname.replace('/api/mobile/v1', '');
    const route = routes[key];
    assert.ok(route, `Unexpected endpoint ${key}`);
    return typeof route === 'function' ? route(request) : route.clone();
  });
}

function keychain(initial: string | null = null) {
  let value = initial;
  return {
    read: async () => value,
    write: async (next: string) => { value = next; },
    clear: async () => { value = null; },
  };
}

test('学校邮箱验码成功后，未完善资料的成员先进入资料页', async () => {
  const api = server({
    'POST /auth/verify-code': Response.json({ status: 'signed_in', member, session }),
  });
  const auth = createAuth(api, keychain());

  await auth.restore();
  await auth.verifyCode('context-fixture', '012345');

  assert.equal(auth.snapshot().phase, 'onboarding');
});

test('刷新凭据暂时无法写入时，重试恢复使用刚轮换的凭据', async () => {
  const old = { ...session, expiresAt: 100 };
  const replacement = { ...session, accessToken: 'access-new', refreshToken: 'refresh-new' };
  const storage = keychain(JSON.stringify({ mode: 'active', session: old }));
  let failWrite = true;
  let refreshed = false;
  const api = server({
    'POST /auth/refresh': () => {
      if (refreshed) return Response.json({ status: 'session_invalid' }, { status: 401 });
      refreshed = true;
      return Response.json({ status: 'refreshed', session: replacement });
    },
    'GET /session': request => request.headers.get('authorization') === 'Bearer access-new'
      ? Response.json({ status: 'ok', member: { ...member, onboardingComplete: true } })
      : Response.json({ status: 'access_token_invalid' }, { status: 401 }),
  });
  const auth = createAuth(api, { ...storage, write: async next => {
    if (failWrite) throw new Error('Keychain temporarily unavailable');
    await storage.write(next);
  } });

  await auth.restore();
  assert.equal(auth.snapshot().phase, 'unavailable');
  failWrite = false;
  await auth.restore();
  assert.equal(auth.snapshot().phase, 'signedIn');
});

test('提交资料后依据服务端准入结果进入首页', async () => {
  const draft = { displayName: '测试同学', major: '', gradYear: '' };
  let saved = false;
  const api = server({
    'POST /auth/verify-code': Response.json({ status: 'signed_in', member, session }),
    'PATCH /profile': async request => {
      assert.equal(request.headers.get('authorization'), 'Bearer access-fixture');
      assert.deepEqual(await request.json(), draft);
      saved = true;
      return Response.json({ status: 'saved' });
    },
    'GET /session': () => Response.json({ status: 'ok', member: { ...member, onboardingComplete: saved } }),
  });
  const auth = createAuth(api, keychain());
  await auth.restore();
  await auth.verifyCode('context-fixture', '012345');
  await auth.saveProfile(draft);
  assert.equal(auth.snapshot().phase, 'signedIn');
});

test('恢复网络后可重试验证，暂时故障不会删除会话', async () => {
  let unavailable = true;
  const api = server({
    'GET /session': () => unavailable
      ? Response.json({ status: 'temporarily_unavailable' }, { status: 503 })
      : Response.json({ status: 'ok', member: { ...member, onboardingComplete: true } }),
  });
  const storage = keychain(JSON.stringify({ mode: 'active', session }));
  const auth = createAuth(api, storage);
  await auth.restore();
  assert.equal(auth.snapshot().phase, 'unavailable');
  unavailable = false;
  const restarted = createAuth(api, storage);
  await restarted.restore();
  assert.equal(restarted.snapshot().phase, 'signedIn');
});

test('前台临时断网保留已验证会话，明确撤销后锁定并清理', async () => {
  let status = 'ok';
  const api = server({
    'GET /session': () => {
      if (status === 'ok') return Response.json({ status, member: { ...member, onboardingComplete: true } });
      return Response.json({ status }, { status: status === 'temporarily_unavailable' ? 503 : 401 });
    },
  });
  const storage = keychain(JSON.stringify({ mode: 'active', session }));
  const auth = createAuth(api, storage);
  await auth.restore();
  const scope = auth.memberScope();
  status = 'temporarily_unavailable';
  await auth.restore({ keepMemberOffline: true });
  assert.equal(auth.snapshot().phase, 'signedIn');
  assert.equal(auth.memberScope(), scope);
  status = 'session_invalid';
  await auth.restore({ keepMemberOffline: true });
  assert.equal(auth.snapshot().phase, 'signedOut');
  assert.equal(await storage.read(), null);
});

test('离线时令牌自然到期，前台和业务刷新均保留已验证页面并阻止业务请求', async () => {
  let now = (session.expiresAt - 60) * 1000;
  let offline = false;
  const refreshed = { ...session, accessToken: 'access-new', refreshToken: 'refresh-new', expiresAt: session.expiresAt + 600 };
  const api = server({
    'GET /session': Response.json({ status: 'ok', member: { ...member, onboardingComplete: true } }),
    'POST /auth/refresh': () => offline
      ? Response.json({ status: 'temporarily_unavailable' }, { status: 503 })
      : Response.json({ status: 'refreshed', session: refreshed }),
  });
  const storage = keychain(JSON.stringify({ mode: 'active', session }));
  const auth = createAuth(api, storage, () => now);
  await auth.restore();
  const scope = auth.memberScope();
  now = session.expiresAt * 1000;
  offline = true;
  await auth.restore({ keepMemberOffline: true });
  assert.equal(auth.snapshot().phase, 'signedIn');
  let operations = 0;
  await assert.rejects(auth.withMember(async () => { operations += 1; }), { message: 'temporarily_unavailable' });
  assert.equal(operations, 0);
  assert.equal(auth.snapshot().phase, 'signedIn');
  assert.equal(auth.memberScope(), scope);
  offline = false;
  await auth.restore({ keepMemberOffline: true });
  assert.equal(await auth.withMember(async token => token), 'access-new');
});

test('退出接口暂时失败后，重启不会恢复受保护界面', async () => {
  let offline = true;
  const api = server({
    'GET /session': Response.json({ status: 'ok', member: { ...member, onboardingComplete: true } }),
    'POST /auth/sign-out': request => {
      assert.equal(request.headers.get('authorization'), 'Bearer access-fixture');
      return offline
        ? Response.json({ status: 'temporarily_unavailable' }, { status: 503 })
        : Response.json({ status: 'signed_out' });
    },
  });
  const storage = keychain(JSON.stringify({ mode: 'active', session }));
  const auth = createAuth(api, storage);
  await auth.restore();
  await auth.signOut();
  assert.equal(auth.snapshot().phase, 'revoking');
  const restarted = createAuth(api, storage);
  await restarted.restore();
  assert.equal(restarted.snapshot().phase, 'revoking');
  offline = false;
  await restarted.signOut();
  assert.deepEqual(restarted.snapshot(), { phase: 'signedOut', reason: 'signed_out', busy: false });
  const afterExit = createAuth(api, storage);
  await afterExit.restore();
  assert.equal(afterExit.snapshot().phase, 'signedOut');
});

test('Keychain 拒绝写入退出标记时，移除旧记录阻止重启恢复登录', async () => {
  const api = server({
    'GET /session': Response.json({ status: 'ok', member: { ...member, onboardingComplete: true } }),
    'POST /auth/sign-out': Response.json({ status: 'temporarily_unavailable' }, { status: 503 }),
  });
  const storage = keychain(JSON.stringify({ mode: 'active', session }));
  const auth = createAuth(api, { ...storage, write: async () => { throw Error('Keychain write unavailable'); } });
  await auth.restore();
  await auth.signOut();
  assert.deepEqual(auth.snapshot(), { phase: 'revoking', localLocked: true, busy: false });
  const restarted = createAuth(api, storage);
  await restarted.restore();
  assert.equal(restarted.snapshot().phase, 'signedOut');
});

test('Keychain 无法写入或移除时，状态明确表示本机退出未完成', async () => {
  const api = server({
    'GET /session': Response.json({ status: 'ok', member: { ...member, onboardingComplete: true } }),
  });
  const storage = keychain(JSON.stringify({ mode: 'active', session }));
  const unavailable = async () => { throw Error('Keychain unavailable'); };
  const auth = createAuth(api, { ...storage, write: unavailable, clear: unavailable });
  await auth.restore();
  await auth.signOut();
  assert.deepEqual(auth.snapshot(), { phase: 'revoking', localLocked: false, busy: false });
});

test('验码结果不明确时，需要换用新发码上下文才能再次验码', async () => {
  let originalAttempts = 0;
  const api = server({
    'POST /auth/verify-code': async request => {
      const body = await request.json();
      if (body.context === 'first-context') {
        originalAttempts += 1;
        return Response.json({ status: 'temporarily_unavailable' }, { status: 503 });
      }
      return Response.json({ status: 'signed_in', member, session });
    },
  });
  const auth = createAuth(api, keychain());
  await auth.restore();
  await assert.rejects(auth.verifyCode('first-context', '012345'), { message: 'verification_interrupted' });
  await assert.rejects(auth.verifyCode('first-context', '012345'), { message: 'verification_interrupted' });
  assert.equal(originalAttempts, 1);
  await auth.verifyCode('new-context', '678901');
  assert.equal(auth.snapshot().phase, 'onboarding');
});

test('密码登录可以进入首页，也能区分服务端要求的邮箱重新验证', async () => {
  let mustVerify = true;
  const api = server({
    'POST /auth/password-sign-in': async request => {
      assert.deepEqual(await request.json(), { email: member.email, password: 'fixture-only' });
      return mustVerify
        ? Response.json({ status: 'reverification_required' }, { status: 401 })
        : Response.json({ status: 'signed_in', member: { ...member, onboardingComplete: true }, session });
    },
  });
  const auth = createAuth(api, keychain());
  await auth.restore();
  await assert.rejects(auth.passwordSignIn(member.email, 'fixture-only'), { message: 'reverification_required' });
  assert.equal(auth.snapshot().phase, 'signedOut');
  mustVerify = false;
  await auth.passwordSignIn(member.email, 'fixture-only');
  assert.equal(auth.snapshot().phase, 'signedIn');
});

test('明确会话失效会清除凭据，提示重新登录', async () => {
  const expired = { ...session, expiresAt: 100 };
  const api = server({ 'POST /auth/refresh': Response.json({ status: 'session_invalid' }, { status: 401 }) });
  const storage = keychain(JSON.stringify({ mode: 'active', session: expired }));
  const auth = createAuth(api, storage);
  await auth.restore();
  assert.deepEqual(auth.snapshot(), { phase: 'signedOut', reason: 'session_invalid', busy: false });
  assert.equal(await storage.read(), null);
});

test('学校列表决定发码用的学校 ID，验码上下文由服务端返回', async () => {
  const school = { id: 'example', nameEn: 'Example', nameZh: '示例学校', emailDomains: ['example.edu'] };
  const api = server({
    'GET /schools': Response.json({ status: 'ok', schools: [school] }),
    'POST /auth/request-code': async request => {
      assert.deepEqual(await request.json(), { schoolId: school.id, email: member.email });
      assert.equal(request.headers.has('authorization'), false);
      return Response.json({ status: 'code_sent', context: 'signed-context', email: member.email, resendAfterSeconds: 60 });
    },
  });
  assert.deepEqual(await api.schools(), [school]);
  assert.deepEqual(await api.requestCode(school.id, member.email), { context: 'signed-context', email: member.email, resendAfterSeconds: 60 });
});

test('环境缺失、非 HTTPS 或测试版指向已知生产域名时终止配置', () => {
  assert.equal(readConfig(undefined, 'https://test.example.edu'), null);
  assert.equal(readConfig('preview', 'http://test.example.edu'), null);
  assert.equal(readConfig('development', 'https://course-mate-three.vercel.app'), null);
  assert.deepEqual(readConfig('preview', 'https://course-mate-three.vercel.app'), { environment: 'preview', origin: 'https://course-mate-three.vercel.app' });
  assert.deepEqual(readConfig('preview', 'https://test.example.edu/'), { environment: 'preview', origin: 'https://test.example.edu' });
});
