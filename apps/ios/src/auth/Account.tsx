import { useEffect, useRef, useState } from 'react';
import { Alert, Image, Linking, StyleSheet, Text, View } from 'react-native';

import { Action, Avatar, Field, Header, Loading, Notice, Page, Row, Screen, Section, theme } from '../ui';
import { MobileApiError, type CodeChallenge, type DeletionChallenge, type FieldErrors, type Member, type MobileApi, type OwnProfile, type ProfileDraft } from './api';
import type { Auth } from './session';
import { errorMessage } from './SignIn';

const legalOrigin = 'https://course-mate-three.vercel.app';
const contact = 'coursemate89@gmail.com';
const emptyProfile: ProfileDraft = { displayName: '', major: '', gradYear: '' };

function useAction(busy = false) {
  const active = useRef(false);
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null);
  async function run(action: () => Promise<string | void>) {
    if (active.current || busy) return;
    active.current = true;
    setWorking(true);
    setResult(null);
    try {
      const text = await action();
      if (text) setResult({ text, error: false });
    } catch (error) {
      setResult({ text: errorMessage(error), error: true });
    } finally {
      active.current = false;
      setWorking(false);
    }
  }
  return { busy: busy || working, run, notice: result ? <Notice error={result.error}>{result.text}</Notice> : null };
}

export function ProfileForm({ busy, initial = emptyProfile, onboarding, save }: {
  busy: boolean; initial?: ProfileDraft; onboarding?: boolean; save: (draft: ProfileDraft) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const work = useAction(busy);
  function update(field: keyof ProfileDraft, value: string) {
    setDraft(previous => ({ ...previous, [field]: value }));
    setErrors(previous => ({ ...previous, [field]: undefined }));
  }
  function submit() {
    void work.run(async () => {
      setErrors({});
      try { await save({ displayName: draft.displayName, major: draft.major, gradYear: draft.gradYear }); }
      catch (error) {
        if (!(error instanceof MobileApiError) || error.status !== 'invalid') throw error;
        setErrors(error.fieldErrors);
        return;
      }
      if (!onboarding) return '个人资料已保存。';
    });
  }
  return <>
    <Field label="显示名称（必填）" value={draft.displayName} editable={!work.busy} error={errors.displayName}
      onChangeText={value => update('displayName', value)} />
    <Field label="专业（选填）" value={draft.major} editable={!work.busy} error={errors.major}
      onChangeText={value => update('major', value)} />
    <Field label="毕业年份（选填）" placeholder="例如 2029" value={draft.gradYear} editable={!work.busy}
      error={errors.gradYear} keyboardType="number-pad" maxLength={4} onChangeText={value => update('gradYear', value)} />
    {work.notice}
    <Action label={work.busy ? '正在保存…' : onboarding ? '保存并继续' : '保存个人资料'}
      disabled={work.busy || !draft.displayName.trim()} onPress={submit} />
  </>;
}

function useOwnProfile(api: MobileApi, auth: Auth) {
  const [profile, setProfile] = useState<OwnProfile | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void auth.withMember(api.profile).then(
      value => { if (active) { setProfile(value); setError(value ? '' : '找不到个人资料。'); } },
      error => { if (active) setError(errorMessage(error)); },
    );
    return () => { active = false; };
  }, [api, auth, attempt]);
  return { profile, error, retry: () => setAttempt(value => value + 1) };
}

const links = [['帮助与联系', '/support'], ['用户协议与社区规范', '/terms'], ['隐私政策', '/privacy']] as const;

/** “我”标签：横幅头像、资料摘要、常用设置入口、退出与注销。 */
export function MeHome({ api, auth, member, busy, editProfile, openPrivacy, openDeletion }: {
  api: MobileApi; auth: Auth; member: Member; busy: boolean; editProfile: () => void; openPrivacy: () => void;
  openDeletion: () => void;
}) {
  const { profile, error, retry } = useOwnProfile(api, auth);
  const work = useAction(busy);
  const name = profile?.displayName || member.email;
  return <Page embedded header={null}>
    <View style={styles.banner} />
    <View style={styles.identity}>
      <View style={styles.avatarRing}>
        {profile?.avatarUrl?.startsWith('https://')
          ? <Image source={{ uri: profile.avatarUrl }} accessibilityLabel="个人头像" style={styles.avatar} />
          : <Avatar name={name} color="#818cf8" size={72} />}
      </View>
      <Text accessibilityRole="header" style={styles.name}>{name}</Text>
      {profile ? <Text style={styles.meta}>{[profile.major, profile.gradYear ? profile.gradYear + ' 届' : ''].filter(Boolean).join(' · ') || '还没有填写专业和年级'}</Text> : null}
      <Text style={styles.meta}>{member.email}</Text>
    </View>
    {error ? <>
      <Notice error>{error}</Notice>
      <Action label="重试读取资料" secondary disabled={busy} onPress={retry} />
    </> : !profile ? <Loading /> : null}
    <Action label="编辑资料" secondary disabled={work.busy || !profile} onPress={editProfile} />
    <Section>设置</Section>
    <Row onPress={openPrivacy} title="屏蔽与拉黑" />
    {links.slice(1).map(([label, path]) => <Row key={path} title={label} trailing={<Text style={styles.chevron}>↗</Text>}
      onPress={() => { void work.run(() => Linking.openURL(legalOrigin + path)); }} disabled={work.busy} />)}
    <Section>账号</Section>
    <Action label="退出登录" secondary disabled={work.busy} onPress={() => { void auth.signOut(); }} />
    <Action label="永久注销账号" danger disabled={work.busy} onPress={openDeletion} />
    {work.notice}
  </Page>;
}

export function EditProfile({ api, auth, busy, close }: { api: MobileApi; auth: Auth; busy: boolean; close: () => void }) {
  const { profile, error, retry } = useOwnProfile(api, auth);
  return <Page header={<Header title="编辑资料" back={close} backLabel="返回我" />}>
    {profile ? <ProfileForm initial={profile} busy={busy} save={draft => auth.withMember(token => api.saveProfile(token, draft))} />
      : error ? <>
        <Notice error>{error}</Notice>
        <Action label="重试读取资料" secondary disabled={busy} onPress={retry} />
      </> : <Loading />}
  </Page>;
}

export function AccountSettings({ auth, busy, openPassword, openDeletion }: {
  auth: Auth; busy: boolean; openPassword: () => void; openDeletion: () => void;
}) {
  const work = useAction(busy);
  return <Page embedded header={<View style={styles.head}><Text accessibilityRole="header" style={styles.h1}>设置</Text></View>}>
    <Section>安全</Section>
    <Row onPress={openPassword} title="密码管理" detail="设置密码后也可以用密码登录" disabled={work.busy} />
    <Section>帮助与政策</Section>
    {links.map(([label, path]) => <Row key={path} title={label} trailing={<Text style={styles.chevron}>↗</Text>}
      disabled={work.busy} onPress={() => { void work.run(() => Linking.openURL(legalOrigin + path)); }} />)}
    <Section>账号</Section>
    <Action label="退出当前设备" secondary disabled={work.busy} onPress={() => { void auth.signOut(); }} />
    <Action label="永久注销账号" danger disabled={work.busy} onPress={openDeletion} />
    {work.notice}
  </Page>;
}

export function PasswordSettings({ api, auth, busy, close }: {
  api: MobileApi; auth: Auth; busy: boolean; close: () => void;
}) {
  const [status, setStatus] = useState<boolean | null>(null);
  const [challenge, setChallenge] = useState<(CodeChallenge & { resendAt: number }) | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const work = useAction(busy);
  useEffect(() => {
    let active = true;
    void auth.withMember(api.passwordStatus).then(value => { if (active) setStatus(current => current ?? value); }, () => undefined);
    return () => { active = false; };
  }, [api, auth]);
  useEffect(() => {
    if (!challenge) return;
    const timer = setInterval(() => setRemaining(Math.max(0, Math.ceil((challenge.resendAt - Date.now()) / 1000))), 1000);
    return () => clearInterval(timer);
  }, [challenge]);

  function sendCode() {
    void work.run(async () => {
      const result = await auth.withMember(api.passwordCode);
      setChallenge({ ...result, resendAt: Date.now() + result.resendAfterSeconds * 1000 });
      setRemaining(result.resendAfterSeconds);
      setCode('');
    });
  }
  function save() {
    if (!challenge) return;
    void work.run(async () => {
      if (password !== confirmation) throw new MobileApiError('password_mismatch');
      try { await auth.changePassword(challenge.context, code, password); }
      catch (error) {
        if (error instanceof MobileApiError && ['temporarily_unavailable', 'invalid_response', 'invalid_context'].includes(error.status)) {
          setChallenge(null);
          setCode('');
        }
        throw error;
      }
      setStatus(true);
      setChallenge(null);
      setCode('');
      setPassword('');
      setConfirmation('');
      return '密码已保存。其他设备可能需要重新登录。';
    });
  }
  return <Screen title="密码管理">
    <Action label="返回设置" secondary disabled={work.busy} onPress={close} />
    {status !== null ? <Notice>{status ? '已设置密码' : '尚未设置密码'}</Notice> : null}
    <Action label={remaining > 0 ? '重新发送（' + remaining + ' 秒）' : '发送邮箱验证码'} secondary
      disabled={work.busy || remaining > 0} onPress={sendCode} />
    {challenge ? <>
      <Notice>验证码已发送至 {challenge.email}。</Notice>
      <Field label="6 位邮箱验证码" value={code} onChangeText={value => setCode(value.replace(/\D/g, ''))} maxLength={6}
        keyboardType="number-pad" textContentType="oneTimeCode" editable={!work.busy} />
      <Field label="新密码（至少 8 位）" value={password} onChangeText={setPassword} secureTextEntry
        textContentType="newPassword" autoCapitalize="none" editable={!work.busy} />
      <Field label="确认新密码" value={confirmation} onChangeText={setConfirmation} secureTextEntry
        textContentType="newPassword" autoCapitalize="none" editable={!work.busy} />
      <Action label="保存密码" disabled={work.busy || code.length !== 6 || password.length < 8 || !confirmation} onPress={save} />
    </> : null}
    {work.notice}
  </Screen>;
}

export function AccountDeletion({ auth, busy, close, pending = false }: {
  auth: Auth; busy: boolean; close?: () => void; pending?: boolean;
}) {
  const [challenge, setChallenge] = useState<DeletionChallenge | null>(null);
  const [code, setCode] = useState('');
  const work = useAction(busy);
  function sendCode() {
    void work.run(async () => {
      setChallenge(await auth.deletionCode());
      setCode('');
      return '验证码已发送到当前账号邮箱。';
    });
  }
  function confirm() {
    if (!challenge) return;
    Alert.alert('确认永久注销？', '账号和本人资料将永久删除。', [
      { text: '取消', style: 'cancel' },
      { text: '永久注销', style: 'destructive', onPress: () => {
        void work.run(async () => {
          try { await auth.submitDeletion(challenge, code); }
          catch (error) {
            if (error instanceof MobileApiError && error.status === 'invalid_challenge') setChallenge(null);
            throw error;
          }
        });
      } },
    ]);
  }
  return <Screen title={pending ? '正在确认注销结果' : '永久注销账号'}>
    {close ? <Action label="返回" secondary disabled={work.busy} onPress={close} /> : null}
    {pending ? <>
      <Notice>本机已锁定账号内容。你可以联网查询原请求的结果。</Notice>
      <Action label="查询注销结果" disabled={work.busy} onPress={() => {
        void work.run(async () => { await auth.checkDeletion(); return '如果账号仍显示在此页，表示服务端尚未确认完成。'; });
      }} />
      <Action label="重新验证原账号" secondary disabled={work.busy} onPress={auth.openDeletionLogin} />
    </> : <Notice>注销会永久删除账号、本人资料和消息正文。其他人发送的内容会保留，相关举报会匿名保留。</Notice>}
    <Action label={challenge || pending ? '重新发送注销验证码' : '发送注销验证码'} secondary disabled={work.busy} onPress={sendCode} />
    {challenge ? <>
      <Field label="6 位邮箱验证码" value={code} onChangeText={value => setCode(value.replace(/\D/g, ''))} maxLength={6}
        keyboardType="number-pad" textContentType="oneTimeCode" editable={!work.busy} />
      <Action label="永久注销账号" disabled={work.busy || code.length !== 6} onPress={confirm} />
    </> : null}
    {work.notice}
  </Screen>;
}

export function SuspendedAccount({ auth, busy }: { auth: Auth; busy: boolean }) {
  const [deleting, setDeleting] = useState(false);
  const work = useAction(busy);
  if (deleting) return <AccountDeletion auth={auth} busy={busy} close={() => setDeleting(false)} />;
  return <Screen title="账号已停用">
    <Notice>如有异议，请发送邮件至 {contact} 申诉。</Notice>
    <Action label="发送申诉邮件" secondary disabled={work.busy} onPress={() => {
      void work.run(() => Linking.openURL('mailto:' + contact));
    }} />
    <Action label="退出登录" secondary disabled={work.busy} onPress={() => { void auth.signOut(); }} />
    <Action label="永久注销账号" secondary disabled={work.busy} onPress={() => setDeleting(true)} />
    {work.notice}
  </Screen>;
}

const styles = StyleSheet.create({
  banner: { height: 88, marginHorizontal: -12, marginTop: -12, backgroundColor: theme.brand },
  identity: { marginTop: -54, gap: 2 },
  avatarRing: { alignSelf: 'flex-start', borderRadius: 42, borderWidth: 6, borderColor: theme.panel, marginBottom: 6 },
  avatar: { width: 72, height: 72, borderRadius: 36 },
  name: { color: theme.ink, fontSize: 22, fontWeight: '800' },
  meta: { color: theme.muted, fontSize: 14 },
  head: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: theme.line },
  h1: { color: theme.ink, fontSize: 22, fontWeight: '800' },
  chevron: { color: theme.muted, fontSize: 15 },
});
