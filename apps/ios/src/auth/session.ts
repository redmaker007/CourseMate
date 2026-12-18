import { toByteArray } from 'base64-js';

import { MobileApiError, readSession, validReceipt, type DeletionChallenge, type Login, type Member, type MobileApi, type ProfileDraft, type Session } from './api.ts';

export type CredentialStore = {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  clear(): Promise<void>;
};

type SignOutReason = 'signed_out' | 'session_invalid' | 'membership_denied' | 'reverification_required' | 'deletion_completed';
type Credentials = { mode: 'active' | 'suspended' | 'revoking'; session: Session; restricted?: boolean; receipts?: string[] };
type View =
  | { phase: 'restoring' }
  | { phase: 'signedOut'; reason: SignOutReason }
  | { phase: 'onboarding' | 'signedIn'; member: Member }
  | { phase: 'suspended' | 'deleting' | 'deletionLogin' }
  | { phase: 'unavailable'; canSignOut: boolean }
  | { phase: 'revoking'; localLocked: boolean };

export type AuthSnapshot = View & { busy: boolean };

function decodeCredentials(value: string): Credentials | null {
  try {
    const stored = JSON.parse(value);
    if (stored?.mode !== 'active' && stored?.mode !== 'revoking' && stored?.mode !== 'suspended') return null;
    if (stored.receipts !== undefined && (!Array.isArray(stored.receipts) || !stored.receipts.every(validReceipt))) return null;
    return { mode: stored.mode, session: readSession(stored.session), restricted: stored.restricted === true, receipts: stored.receipts };
  } catch {
    return null;
  }
}

function errorStatus(error: unknown): string | undefined {
  return error instanceof MobileApiError ? error.status : undefined;
}

function revokedReason(error: unknown): SignOutReason | null {
  const status = errorStatus(error);
  if (status === 'session_invalid' || status === 'membership_denied' || status === 'reverification_required') {
    return status;
  }
  return null;
}

function subject(session: Session) {
  try {
    // 仅匹配服务端已发给本机的会话，注销身份仍由服务端核验。
    const payload = session.accessToken.split('.')[1];
    if (!payload) return null;
    const bytes = toByteArray(payload.padEnd(Math.ceil(payload.length / 4) * 4, '='));
    const value: unknown = JSON.parse(String.fromCharCode(...bytes)).sub;
    return typeof value === 'string' && value ? value : null;
  } catch {
    return null;
  }
}

export function createAuth(api: MobileApi, storage: CredentialStore, now = Date.now) {
  let view: View = { phase: 'restoring' };
  let snapshot: AuthSnapshot = { ...view, busy: false };
  let credentials: Credentials | null = null;
  let needsPersist = false;
  let interruptedVerification: string | null = null;
  let authWork: Promise<void> | null = null;
  let memberGeneration = 0;
  let memberContext: Member | null = null;
  const listeners = new Set<() => void>();

  function publish(next: View, busy = snapshot.busy) {
    if (next.phase !== 'unavailable') {
      const member = next.phase === 'signedIn' ? next.member : null;
      if (member?.userId !== memberContext?.userId || member?.currentSchoolId !== memberContext?.currentSchoolId) {
        memberGeneration += 1;
      }
      memberContext = member;
    }
    view = next;
    snapshot = { ...next, busy };
    for (const listener of listeners) listener();
  }

  function run(operation: () => Promise<void>) {
    if (authWork) return authWork;
    const work = Promise.resolve().then(operation).finally(() => {
      authWork = null;
      publish(view, false);
    });
    authWork = work;
    publish(view, true);
    return work;
  }

  async function runAccountAction(operation: () => Promise<void>) {
    while (authWork) await authWork.catch(() => undefined);
    await run(operation);
  }

  async function persist(next: Credentials) {
    credentials = next;
    needsPersist = true;
    await storage.write(JSON.stringify(next));
    needsPersist = false;
  }

  async function clearCredentials(reason: SignOutReason) {
    await storage.clear();
    credentials = null;
    needsPersist = false;
    publish({ phase: 'signedOut', reason });
  }

  function showMember(member: Member) {
    publish({ phase: member.onboardingComplete ? 'signedIn' : 'onboarding', member });
  }

  function expiring(session: Session) {
    return session.expiresAt * 1000 <= now() + 30_000;
  }

  async function refresh(current: Credentials) {
    const session = await api.refresh(current.session.refreshToken);
    const updated = { ...current, session };
    await persist(updated);
    return updated;
  }

  function canKeepMemberOffline(error: unknown, prior: Credentials | null) {
    return errorStatus(error) === 'temporarily_unavailable' && view.phase === 'signedIn' && !needsPersist &&
      prior?.mode === 'active' && credentials?.mode === 'active' &&
      prior.session.accessToken === credentials.session.accessToken &&
      prior.session.refreshToken === credentials.session.refreshToken;
  }

  async function readCurrentMember(current: Credentials) {
    let latest = current;
    if (expiring(current.session)) {
      latest = await refresh(current);
      return api.member(latest.session.accessToken);
    }
    try {
      return await api.member(latest.session.accessToken);
    } catch (error) {
      if (errorStatus(error) !== 'access_token_invalid') throw error;
      latest = await refresh(latest);
      return api.member(latest.session.accessToken);
    }
  }

  async function revoke(current: Credentials) {
    const localLocked = view.phase === 'revoking' ? view.localLocked : current.mode === 'revoking';
    publish({ phase: 'revoking', localLocked });
    let latest: Credentials = current.mode === 'revoking' ? current
      : { mode: 'revoking', session: current.session, restricted: current.mode === 'suspended' };

    if (!localLocked || needsPersist) {
      try {
        await persist(latest);
      } catch {
        try {
          // 写标记失败时移除旧会话，凭据只留在当前进程用于撤销。
          await storage.clear();
          needsPersist = false;
        } catch {
          return;
        }
      }
      publish({ phase: 'revoking', localLocked: true });
    }

    if (latest.restricted && latest.session.expiresAt * 1000 <= now()) {
      try { await clearCredentials('session_invalid'); } catch { /* 保留本机退出标记，解锁后可重试。 */ }
      return;
    }

    try {
      if (latest.restricted) {
        await api.signOut(latest.session.accessToken);
      } else if (expiring(latest.session)) {
        latest = await refresh(latest);
        await api.signOut(latest.session.accessToken);
      } else {
        try {
          await api.signOut(latest.session.accessToken);
        } catch (error) {
          if (errorStatus(error) !== 'access_token_invalid') throw error;
          latest = await refresh(latest);
          await api.signOut(latest.session.accessToken);
        }
      }
    } catch (error) {
      if (errorStatus(error) !== 'session_invalid' && !(latest.restricted && errorStatus(error) === 'access_token_invalid')) return;
    }
    try {
      await clearCredentials('signed_out');
    } catch {
      // 留下退出标记，供安全存储恢复后继续清理。
    }
  }

  async function handleSessionError(error: unknown) {
    if (errorStatus(error) === 'account_suspended' && credentials) {
      publish({ phase: 'suspended' });
      try { await persist({ ...credentials, mode: 'suspended' }); } catch { /* 下次恢复时重试安全存储。 */ }
      return;
    }
    const reason = revokedReason(error);
    if (reason) {
      try {
        await clearCredentials(reason);
        return;
      } catch {
        // 无法清理凭据时仍阻止访问受保护的界面。
      }
    }
    publish({ phase: 'unavailable', canSignOut: credentials !== null });
  }

  function restore({ keepMemberOffline = false } = {}) {
    return run(async () => {
      if (view.phase === 'signedOut' || view.phase === 'deletionLogin') return;
      if (view.phase === 'revoking' && credentials) {
        await revoke(credentials);
        return;
      }
      const previouslyVerified = keepMemberOffline && view.phase === 'signedIn' && !needsPersist ? credentials : null;
      let checkingServer = false;
      try {
        let current: Credentials | null;
        if (credentials && needsPersist) {
          current = credentials;
          await persist(current);
        } else {
          const saved = await storage.read();
          current = saved ? decodeCredentials(saved) : null;
          if (!current && saved) await storage.clear();
        }
        credentials = current;
        if (!current) {
          publish({ phase: 'signedOut', reason: 'signed_out' });
          return;
        }
        if (current.receipts?.length) {
          publish({ phase: 'deleting' });
          await checkDeletionReceipts(current).catch(() => undefined);
          return;
        }
        if (current.mode === 'suspended') {
          if (current.session.expiresAt * 1000 <= now()) await clearCredentials('session_invalid');
          else publish({ phase: 'suspended' });
          return;
        }
        if (current.mode === 'revoking') {
          await revoke(current);
          return;
        }
        checkingServer = true;
        showMember(await readCurrentMember(current));
      } catch (error) {
        if (checkingServer && canKeepMemberOffline(error, previouslyVerified)) return;
        await handleSessionError(error);
      }
    });
  }

  function acceptLogin(request: () => Promise<Login>) {
    return run(async () => {
      if (view.phase !== 'signedOut' && view.phase !== 'deletionLogin') return;
      const pending = view.phase === 'deletionLogin' ? credentials : null;
      const result = await request();
      const mode = result.member ? 'active' : 'suspended';
      if (pending) {
        const owner = subject(pending.session);
        if (!owner || owner !== (result.member?.userId ?? subject(result.session))) {
          await api.signOut(result.session.accessToken).catch(() => undefined);
          throw new MobileApiError('deletion_identity_mismatch');
        }
        await persist({ mode, session: result.session, receipts: pending.receipts });
        publish({ phase: 'deleting' });
        return;
      }
      try {
        await persist({ mode, session: result.session });
      } catch {
        credentials = null;
        needsPersist = false;
        try {
          await api.signOut(result.session.accessToken);
        } catch {
          // 本次会话没有通过客户端准入，不进入受保护界面。
        }
        throw new MobileApiError('secure_storage_unavailable');
      }
      if (result.member) showMember(result.member);
      else publish({ phase: 'suspended' });
    });
  }

  async function verifyCode(context: string, code: string) {
    if (context === interruptedVerification) throw new MobileApiError('verification_interrupted');
    try {
      await acceptLogin(() => api.verifyCode(context, code));
    } catch (error) {
      const status = errorStatus(error);
      if (status === 'temporarily_unavailable' || status === 'invalid_response' || status === 'secure_storage_unavailable') {
        // 服务端可能已经消费验证码，改用下一次发码返回的校验上下文。
        interruptedVerification = context;
        throw new MobileApiError('verification_interrupted');
      }
      throw error;
    }
  }

  function saveProfile(draft: ProfileDraft) {
    return run(async () => {
      if (view.phase !== 'onboarding' || credentials?.mode !== 'active') return;
      let current = credentials;
      try {
        if (expiring(current.session)) current = await refresh(current);
        try {
          await api.saveProfile(current.session.accessToken, draft);
        } catch (error) {
          if (errorStatus(error) !== 'access_token_invalid') throw error;
          current = await refresh(current);
          await api.saveProfile(current.session.accessToken, draft);
        }
      } catch (error) {
        if (revokedReason(error) || errorStatus(error) === 'account_suspended') await handleSessionError(error);
        else if (needsPersist) await handleSessionError(error);
        else throw error;
        return;
      }
      try {
        showMember(await readCurrentMember(current));
      } catch (error) {
        await handleSessionError(error);
      }
    });
  }

  async function withMember<T>(operation: (accessToken: string) => Promise<T>, generation = memberGeneration): Promise<T> {
    function active() {
      if (generation !== memberGeneration || view.phase !== 'signedIn' || credentials?.mode !== 'active' || credentials.receipts?.length) {
        throw new MobileApiError('authentication_required');
      }
      return credentials;
    }

    async function refreshAccess(previousToken: string) {
      if (authWork) await authWork;
      await run(async () => {
        const current = active();
        if (current.session.accessToken !== previousToken) return;
        try {
          const updated = await refresh(current);
          showMember(await api.member(updated.session.accessToken));
        } catch (error) {
          if (!canKeepMemberOffline(error, current)) await handleSessionError(error);
          throw error;
        }
      });
    }

    let requestToken: string | null = null;
    async function send(current: Credentials) {
      requestToken = current.session.accessToken;
      const result = await operation(requestToken);
      active();
      return result;
    }

    if (authWork) await authWork;
    let current = active();
    if (expiring(current.session)) {
      await refreshAccess(current.session.accessToken);
      current = active();
    }
    try {
      try {
        return await send(current);
      } catch (error) {
        if (errorStatus(error) !== 'access_token_invalid') throw error;
        await refreshAccess(current.session.accessToken);
        return await send(active());
      }
    } catch (error) {
      const suspended = errorStatus(error) === 'account_suspended';
      if (generation === memberGeneration && (revokedReason(error) || suspended)) {
        while (authWork) await authWork.catch(() => undefined);
        if (generation === memberGeneration) {
          if (suspended) await run(() => handleSessionError(error));
          else if (requestToken !== credentials?.session.accessToken) await restore({ keepMemberOffline: true });
          else await run(() => handleSessionError(error));
        }
      } else if (generation === memberGeneration && errorStatus(error) === 'onboarding_required') {
        await restore();
      }
      throw error;
    }
  }

  function changePassword(context: string, code: string, password: string) {
    return runAccountAction(async () => {
      if (view.phase !== 'signedIn' || credentials?.mode !== 'active' || credentials.receipts?.length) {
        throw new MobileApiError('authentication_required');
      }
      try {
        let current = credentials;
        if (expiring(current.session)) current = await refresh(current);
        let session: Session;
        try {
          session = await api.setPassword(current.session.accessToken, context, code, password);
        } catch (error) {
          if (errorStatus(error) !== 'access_token_invalid') throw error;
          current = await refresh(current);
          session = await api.setPassword(current.session.accessToken, context, code, password);
        }
        await persist({ mode: 'active', session });
      } catch (error) {
        if (needsPersist || revokedReason(error) || errorStatus(error) === 'account_suspended') await handleSessionError(error);
        throw error;
      }
      try { showMember(await api.member(credentials.session.accessToken)); }
      catch (error) { await handleSessionError(error); }
    });
  }

  async function checkDeletionReceipts(current: Credentials) {
    for (const receipt of current.receipts ?? []) {
      if (await api.deletionCompleted(receipt)) {
        await clearCredentials('deletion_completed');
        return true;
      }
    }
    return false;
  }

  async function deletionAccess() {
    const current = credentials;
    if (!current || current.mode === 'revoking' || !['signedIn', 'onboarding', 'suspended', 'deleting'].includes(view.phase)) {
      throw new MobileApiError('authentication_required');
    }
    if (current.mode === 'suspended') {
      if (current.session.expiresAt * 1000 <= now()) throw new MobileApiError('session_invalid');
      return current;
    }
    return expiring(current.session) ? refresh(current) : current;
  }

  async function deletionCode() {
    let challenge: DeletionChallenge | undefined;
    await runAccountAction(async () => {
      let current = await deletionAccess();
      try {
        challenge = await api.deletionCode(current.session.accessToken);
      } catch (error) {
        if (errorStatus(error) !== 'access_token_invalid' || current.mode !== 'active') throw error;
        current = await refresh(current);
        challenge = await api.deletionCode(current.session.accessToken);
      }
    });
    if (!challenge) throw new MobileApiError('temporarily_unavailable');
    return challenge;
  }

  function submitDeletion(challenge: DeletionChallenge, code: string) {
    return runAccountAction(async () => {
      if (!validReceipt(challenge.receiptToken) || challenge.expiresAt * 1000 <= now()) throw new MobileApiError('invalid_challenge');
      const current = await deletionAccess();
      const receipts = current.receipts ?? [];
      if (receipts.includes(challenge.receiptToken)) throw new MobileApiError('deletion_pending');
      try {
        await persist({ ...current, receipts: [...receipts, challenge.receiptToken] });
      } catch {
        // 回执未落盘时不发起删除；恢复时以最后一次可用会话重新验证。
        credentials = current;
        needsPersist = true;
        throw new MobileApiError('secure_storage_unavailable');
      }
      try {
        await api.deleteAccount(current.session.accessToken, challenge, code);
      } catch (error) {
        const status = errorStatus(error) ?? '';
        if (['invalid_request', 'invalid_challenge', 'invalid_or_expired_code',
          'identity_mismatch', 'owner_transfer_required', 'storage_cleanup_required', 'rate_limited'].includes(status)) {
          try { await persist(current); } catch { /* 原回执仍在安全存储中，恢复时重试写入。 */ }
        } else {
          publish({ phase: 'deleting' });
          if ((status === 'access_token_invalid' || status === 'authentication_required') && credentials &&
              await checkDeletionReceipts(credentials).catch(() => false)) return;
        }
        throw error;
      }
      publish({ phase: 'deleting' });
      await clearCredentials('deletion_completed');
    });
  }

  return {
    snapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    restore,
    verifyCode,
    passwordSignIn: (email: string, password: string) => acceptLogin(() => api.passwordSignIn(email, password)),
    saveProfile,
    withMember,
    memberScope: () => memberGeneration,
    changePassword,
    deletionCode,
    submitDeletion,
    checkDeletion: () => runAccountAction(async () => { if (credentials?.receipts?.length) await checkDeletionReceipts(credentials); }),
    openDeletionLogin: () => { if (!authWork && view.phase === 'deleting') publish({ phase: 'deletionLogin' }); },
    closeDeletionLogin: () => { if (!authWork && view.phase === 'deletionLogin') publish({ phase: 'deleting' }); },
    signOut: () => run(async () => { if (credentials && !credentials.receipts?.length) await revoke(credentials); }),
  };
}

export type Auth = ReturnType<typeof createAuth>;
