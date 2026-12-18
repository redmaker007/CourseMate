export type Member = {
  userId: string;
  email: string;
  homeSchoolId: string;
  currentSchoolId: string;
  onboardingComplete: boolean;
};

export type Session = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  tokenType: 'bearer';
};

export type School = {
  id: string;
  nameEn: string;
  nameZh: string;
  emailDomains: string[];
};

export type ProfileDraft = { displayName: string; major: string; gradYear: string };
export type OwnProfile = ProfileDraft & { avatarUrl: string | null };
export type DeletionChallenge = { challengeToken: string; receiptToken: string; expiresAt: number };
export type CodeChallenge = { context: string; email: string; resendAfterSeconds: number };
export type Login = { member: Member; session: Session } | { member: null; session: Session };
export type FieldErrors = Partial<Record<keyof ProfileDraft | 'message' | 'note', string>>;

export class MobileApiError extends Error {
  readonly status: string;
  readonly fieldErrors: FieldErrors;

  constructor(status: string, fieldErrors: FieldErrors = {}) {
    super(status);
    this.name = 'MobileApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

export type Json = Record<string, unknown>;
export type MobileRequestOptions = {
  method?: 'POST' | 'PATCH' | 'PUT';
  body?: Json;
  accessToken?: string;
};

function asObject(value: unknown): Json | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Json
    : undefined;
}

function readMember(value: unknown): Member {
  const member = asObject(value);
  if (!member || typeof member.userId !== 'string' || !member.userId ||
      typeof member.email !== 'string' || typeof member.homeSchoolId !== 'string' ||
      typeof member.currentSchoolId !== 'string' || typeof member.onboardingComplete !== 'boolean') {
    throw new MobileApiError('invalid_response');
  }
  return {
    userId: member.userId,
    email: member.email,
    homeSchoolId: member.homeSchoolId,
    currentSchoolId: member.currentSchoolId,
    onboardingComplete: member.onboardingComplete,
  };
}

export function readSession(value: unknown): Session {
  const session = asObject(value);
  if (!session || typeof session.accessToken !== 'string' || !/^\S{1,8192}$/.test(session.accessToken) ||
      typeof session.refreshToken !== 'string' || !/^\S+$/.test(session.refreshToken) ||
      typeof session.expiresAt !== 'number' || !Number.isSafeInteger(session.expiresAt) ||
      session.expiresAt <= 0 || session.tokenType !== 'bearer') {
    throw new MobileApiError('invalid_response');
  }
  return {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresAt: session.expiresAt,
    tokenType: 'bearer',
  };
}

function readCodeChallenge(result: Json): CodeChallenge {
  if (typeof result.context !== 'string' || !result.context || typeof result.email !== 'string' ||
      typeof result.resendAfterSeconds !== 'number' || !Number.isSafeInteger(result.resendAfterSeconds) ||
      result.resendAfterSeconds < 0) throw new MobileApiError('invalid_response');
  return { context: result.context, email: result.email, resendAfterSeconds: result.resendAfterSeconds };
}

export const validReceipt = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

function readSchool(value: unknown): School {
  const school = asObject(value);
  if (!school || typeof school.id !== 'string' || typeof school.nameEn !== 'string' ||
      typeof school.nameZh !== 'string' || !Array.isArray(school.emailDomains) ||
      !school.emailDomains.every(domain => typeof domain === 'string')) {
    throw new MobileApiError('invalid_response');
  }
  return { id: school.id, nameEn: school.nameEn, nameZh: school.nameZh, emailDomains: school.emailDomains };
}

function readFieldErrors(value: unknown): FieldErrors {
  const input = asObject(value);
  const result: FieldErrors = {};
  for (const key of ['displayName', 'major', 'gradYear', 'message', 'note'] as const) {
    const message = input?.[key];
    if (typeof message === 'string') result[key] = message;
  }
  return result;
}

export function createMobileApi(origin: string, transport: typeof fetch = fetch) {
  async function request(path: string, expected: string | readonly string[], options: MobileRequestOptions = {}, allowSuspendedLogin = false) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    let response: Response;
    let data: Json | undefined;
    try {
      const headers = { Accept: 'application/json' } as Record<string, string>;
      if (options.accessToken) headers.Authorization = 'Bearer ' + options.accessToken;
      if (options.body) headers['Content-Type'] = 'application/json';
      response = await transport(origin + '/api/mobile/v1' + path, {
        method: options.method ?? 'GET',
        headers,
        body: options.body && JSON.stringify(options.body),
        signal: controller.signal,
        redirect: 'error',
      });
      if (response.url && !response.url.startsWith(origin + '/api/mobile/v1/')) {
        throw new MobileApiError('invalid_response');
      }
      if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
        throw new MobileApiError('invalid_response');
      }
      data = asObject(await response.json());
    } catch (error) {
      if (error instanceof MobileApiError) throw error;
      throw new MobileApiError('temporarily_unavailable');
    } finally {
      clearTimeout(timeout);
    }

    if (!data || typeof data.status !== 'string') throw new MobileApiError('invalid_response');
    if (!response.ok) {
      if (allowSuspendedLogin && response.status === 403 && data.status === 'account_suspended') return data;
      throw new MobileApiError(data.status, readFieldErrors(data.fieldErrors));
    }
    if (!(typeof expected === 'string' ? expected === data.status : expected.includes(data.status))) {
      throw new MobileApiError('invalid_response');
    }
    return data;
  }

  async function signIn(path: string, body: Record<string, string>): Promise<Login> {
    const result = await request(path, 'signed_in', { method: 'POST', body }, true);
    return { member: result.status === 'account_suspended' ? null : readMember(result.member), session: readSession(result.session) };
  }

  return {
    request,
    async schools() {
      const result = await request('/schools', 'ok');
      if (!Array.isArray(result.schools)) throw new MobileApiError('invalid_response');
      return result.schools.map(readSchool);
    },
    async requestCode(schoolId: string, email: string) {
      const result = await request('/auth/request-code', 'code_sent', {
        method: 'POST', body: { schoolId, email },
      });
      return readCodeChallenge(result);
    },
    verifyCode: (context: string, code: string) => signIn('/auth/verify-code', { context, code }),
    passwordSignIn: (email: string, password: string) => signIn('/auth/password-sign-in', { email, password }),
    async refresh(refreshToken: string) {
      const result = await request('/auth/refresh', 'refreshed', { method: 'POST', body: { refreshToken } });
      return readSession(result.session);
    },
    async member(accessToken: string) {
      const result = await request('/session', 'ok', { accessToken });
      return readMember(result.member);
    },
    async profile(accessToken: string): Promise<OwnProfile | null> {
      const result = await request('/profile', 'ok', { accessToken });
      if (result.profile === null) return null;
      const profile = asObject(result.profile);
      if (!profile || typeof profile.displayName !== 'string' ||
          (profile.major !== null && typeof profile.major !== 'string') ||
          (profile.gradYear !== null && (typeof profile.gradYear !== 'number' || !Number.isSafeInteger(profile.gradYear))) ||
          (profile.avatarUrl !== null && typeof profile.avatarUrl !== 'string')) throw new MobileApiError('invalid_response');
      return { displayName: profile.displayName, major: profile.major ?? '',
        gradYear: profile.gradYear === null ? '' : String(profile.gradYear), avatarUrl: profile.avatarUrl };
    },
    async saveProfile(accessToken: string, draft: ProfileDraft) {
      await request('/profile', 'saved', { method: 'PATCH', accessToken, body: draft });
    },
    async passwordStatus(accessToken: string) {
      const result = await request('/account/password', 'ok', { accessToken });
      if (typeof result.passwordSet !== 'boolean') throw new MobileApiError('invalid_response');
      return result.passwordSet;
    },
    async passwordCode(accessToken: string) {
      return readCodeChallenge(await request('/account/password/request-code', 'code_sent', { method: 'POST', accessToken, body: {} }));
    },
    async setPassword(accessToken: string, context: string, code: string, password: string) {
      const result = await request('/account/password', 'password_set', { method: 'PUT', accessToken, body: { context, code, password } });
      return readSession(result.session);
    },
    async deletionCode(accessToken: string): Promise<DeletionChallenge> {
      const result = await request('/account/deletion/challenge', 'code_sent', { method: 'POST', accessToken, body: {} });
      if (typeof result.challengeToken !== 'string' || !result.challengeToken || !validReceipt(result.receiptToken) ||
          typeof result.expiresAt !== 'number' || !Number.isSafeInteger(result.expiresAt) || result.expiresAt <= 0) {
        throw new MobileApiError('invalid_response');
      }
      return { challengeToken: result.challengeToken, receiptToken: result.receiptToken, expiresAt: result.expiresAt };
    },
    async deleteAccount(accessToken: string, challenge: DeletionChallenge, code: string) {
      const { challengeToken, receiptToken } = challenge;
      await request('/account/deletion', 'completed', { method: 'POST', accessToken,
        body: { challengeToken, receiptToken, code, confirmation: 'DELETE' } });
    },
    async deletionCompleted(receiptToken: string) {
      const result = await request('/account/deletion/status', ['completed', 'not_completed'], { method: 'POST', body: { receiptToken } });
      return result.status === 'completed';
    },
    async signOut(accessToken: string) {
      await request('/auth/sign-out', 'signed_out', { method: 'POST', accessToken, body: {} });
    },
  };
}

export type MobileApi = ReturnType<typeof createMobileApi>;
