import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Text } from 'react-native';

import { Action, Field, Notice, Screen, theme } from '../ui';
import { MobileApiError, type MobileApi, type School } from './api';
import type { Auth } from './session';

const legalOrigin = 'https://course-mate-three.vercel.app';

function Agreement() {
  const open = (path: string) => { void Linking.openURL(legalOrigin + path).catch(() => undefined); };
  return <Text style={styles.agreement}>登录即表示你同意
    <Text accessibilityRole="link" style={styles.link} onPress={() => open('/terms')}> 用户协议 </Text>和
    <Text accessibilityRole="link" style={styles.link} onPress={() => open('/privacy')}> 隐私政策</Text>
  </Text>;
}

type CodeRequest = { context: string; email: string; schoolId: string; resendAt: number };

const errors: Record<string, string> = {
  invalid_credentials: '邮箱或密码不正确。也可以改用邮箱验证码登录。',
  invalid_email: '请输入与所选学校匹配的完整学校邮箱。',
  invalid_or_expired_code: '验证码无效或已过期。请检查验证码，或重新发送。',
  invalid_or_expired_context: '本次验证已过期，请重新发送验证码。',
  verification_interrupted: '未能确认这次验证码校验结果。请稍后重新发送验证码。',
  reverification_required: '请使用学校邮箱验证码重新验证账号。',
  membership_denied: '该账号目前无法访问 CourseMate。',
  account_suspended: '该账号目前无法访问 CourseMate。',
  rate_limited: '请求过于频繁，请稍后再试。',
  secure_storage_unavailable: '无法安全保存会话，请解锁设备后重试。',
  invalid_context: '本次验证已过期，请重新发送验证码。',
  weak_password: '密码至少 8 位，最长 72 个 UTF-8 字节。',
  password_mismatch: '两次输入的密码不一致。',
  invalid_challenge: '注销确认已失效，请重新发送验证码。',
  deletion_identity_mismatch: '请使用提交注销请求的原账号重新验证。',
  deletion_pending: '这次注销仍在确认，请查询原请求结果。',
  session_invalid: '登录已失效，请重新登录。',
  access_token_invalid: '登录已失效，请重新登录。',
  identity_mismatch: '核验身份与当前账号不一致。',
  owner_transfer_required: '请先完成平台所有权转交，再注销账号。',
  storage_cleanup_required: '该账号还有待处理文件，请联系 CourseMate 后再注销。',
};

export function errorMessage(error: unknown) {
  const message = error instanceof MobileApiError ? errors[error.status] : undefined;
  return typeof message === 'string' ? message : '服务暂时不可用，请稍后重试。';
}

export function SignIn({ api, auth, reason, busy, close }: {
  api: MobileApi; auth: Auth; reason: string; busy: boolean; close?: () => void;
}) {
  const [mode, setMode] = useState<'code' | 'password'>('code');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [request, setRequest] = useState<CodeRequest | null>(null);
  const [catalog, setCatalog] = useState<School[] | null>(null);
  const [choosingSchool, setChoosingSchool] = useState(false);
  const [chosenSchool, setChosenSchool] = useState<School | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [verificationInterrupted, setVerificationInterrupted] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    let active = true;
    api.schools().then(
      schools => { if (active) { setCatalog(schools); setCatalogError(false); } },
      () => { if (active) setCatalogError(true); },
    );
    return () => { active = false; };
  }, [api, catalogAttempt]);

  useEffect(() => {
    if (!request) return;
    const tick = () => setRemaining(Math.max(0, Math.ceil((request.resendAt - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [request]);

  const domain = email.trim().split('@').at(-1)?.toLowerCase();
  const inferredSchool = email.includes('@') ? catalog?.find(school => school.emailDomains.includes(domain ?? '')) : null;
  const school = chosenSchool ?? inferredSchool;
  const locked = busy || pending;

  async function submit(action: () => Promise<void>) {
    if (submitting.current || busy) return;
    submitting.current = true;
    setPending(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      setMessage(errorMessage(error));
      if (error instanceof MobileApiError) {
        if (error.status === 'reverification_required') {
          setPassword('');
          setMode('code');
        }
        if (error.status === 'invalid_or_expired_context') {
          setRequest(null);
          setCode('');
        }
        if (error.status === 'verification_interrupted') {
          setVerificationInterrupted(true);
          setCode('');
        }
      }
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  async function sendCode() {
    const schoolId = request?.schoolId ?? school?.id;
    if (!schoolId) {
      setMessage('请输入学校邮箱，或先选择学校。');
      return;
    }
    const sent = await api.requestCode(schoolId, request?.email ?? email.trim());
    setRequest({ context: sent.context, email: sent.email, schoolId, resendAt: Date.now() + sent.resendAfterSeconds * 1000 });
    setRemaining(sent.resendAfterSeconds);
    setVerificationInterrupted(false);
    setCode('');
  }

  const initials = reason === 'reverification_required' ? errors.reverification_required
    : reason === 'deletion_recovery' ? '请重新验证提交注销请求的原账号。'
    : reason === 'deletion_completed' ? '账号已永久注销。'
    : reason === 'session_invalid' ? '登录已失效，请重新登录。'
    : reason === 'membership_denied' ? errors.membership_denied : '';

  if (request) {
    return <Screen title="输入验证码" detail={`验证码已发送到 ${request.email}。`}>
      <Field label="6 位邮箱验证码" value={code} onChangeText={value => setCode(value.replace(/[^0-9]/g, ''))}
        textContentType="oneTimeCode" keyboardType="number-pad" maxLength={6} editable={!locked && !verificationInterrupted} />
      {message ? <Notice error>{message}</Notice> : null}
      <Action label={locked ? '正在处理…' : '验证并登录'} disabled={locked || verificationInterrupted || !/^\d{6}$/.test(code)}
        onPress={() => { void submit(() => auth.verifyCode(request.context, code)); }} />
      <Action label={remaining ? `重新发送（${remaining} 秒）` : '重新发送验证码'} secondary disabled={locked || remaining > 0}
        onPress={() => { void submit(sendCode); }} />
      <Action label="改用其他邮箱" secondary disabled={locked} onPress={() => {
        setRequest(null);
        setCode('');
        setMessage('');
      }} />
      {close ? <Action label="返回注销确认" secondary disabled={locked} onPress={close} /> : null}
      <Agreement />
    </Screen>;
  }

  return <Screen title="学校邮箱登录" detail="用学校邮箱加入同课程的同学群聊。">
    {close ? <Action label="返回注销确认" secondary disabled={locked} onPress={close} /> : null}
    {initials && !message ? <Notice error={reason !== 'deletion_completed' && reason !== 'deletion_recovery'}>{initials}</Notice> : null}
    <Field label="学校邮箱" placeholder="name@school.edu" value={email} autoCapitalize="none" autoCorrect={false}
      keyboardType="email-address" textContentType="username" editable={!locked} onChangeText={value => {
        setEmail(value);
        setChosenSchool(null);
      }} />
    {mode === 'password' ? <Field label="密码" value={password} secureTextEntry textContentType="password"
      autoCapitalize="none" editable={!locked} onChangeText={setPassword} /> : null}
    {mode === 'code' && catalog?.length ? <>
      <Action label={school ? `学校：${school.nameZh || school.nameEn}` : '选择学校'} secondary
        disabled={locked} onPress={() => setChoosingSchool(value => !value)} />
      {choosingSchool ? catalog.map(item => <Action key={item.id} label={item.nameZh || item.nameEn} secondary
        disabled={locked} onPress={() => { setChosenSchool(item); setChoosingSchool(false); }} />) : null}
    </> : null}
    {mode === 'code' && catalogError ? <Action label="重试加载学校列表" secondary disabled={locked}
      onPress={() => { setCatalogError(false); setCatalogAttempt(value => value + 1); }} /> : null}
    {mode === 'code' && catalog && !catalog.length ? <Notice>目前没有开放学校。</Notice> : null}
    {message ? <Notice error>{message}</Notice> : null}
    <Action label={locked ? '正在处理…' : mode === 'code' ? '发送邮箱验证码' : '登录'}
      disabled={locked || !email.trim() || (mode === 'code' ? !catalog?.length : !password)} onPress={() => {
        void submit(mode === 'code' ? sendCode : () => auth.passwordSignIn(email.trim(), password));
      }} />
    <Action label={mode === 'code' ? '使用密码登录' : '使用邮箱验证码'} secondary disabled={locked} onPress={() => {
      setMode(mode === 'code' ? 'password' : 'code');
      setPassword('');
      setMessage('');
    }} />
    <Agreement />
  </Screen>;
}

const styles = StyleSheet.create({
  agreement: { color: theme.muted, fontSize: 13, textAlign: 'center' },
  link: { color: theme.link },
});
