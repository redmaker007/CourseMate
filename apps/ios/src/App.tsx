import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { createMobileApi } from './auth/api';
import { AccountDeletion, ProfileForm, SuspendedAccount } from './auth/Account';
import { createAuth } from './auth/session';
import { SignIn } from './auth/SignIn';
import { config } from './config';
import { Workspace } from './student/Workspace';
import type { Conversation } from './student/conversation';
import { useResume } from './student/lifecycle';
import { Action, Loading, Notice, Screen } from './ui';

function AuthApp({ settings }: { settings: NonNullable<typeof config> }) {
  const [{ api, auth }] = useState(() => {
    const originId = Array.from(settings.origin, character => character.charCodeAt(0).toString(16).padStart(4, '0')).join('');
    const key = `coursemate.${settings.environment}.${originId}.session.v1`;
    const secureOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
    const api = createMobileApi(settings.origin);
    const auth = createAuth(api, {
      read: () => SecureStore.getItemAsync(key, secureOptions),
      write: value => SecureStore.setItemAsync(key, value, secureOptions),
      clear: () => SecureStore.deleteItemAsync(key, secureOptions),
    });
    return { api, auth };
  });
  const state = useSyncExternalStore(auth.subscribe, auth.snapshot, auth.snapshot);
  const memberScope = auth.memberScope();
  const threads = useMemo(() => ({ memberScope, items: new Map<string, Conversation>() }), [memberScope]);

  useEffect(() => {
    void auth.restore();
  }, [auth]);
  useResume(() => { void auth.restore({ keepMemberOffline: true }); });

  switch (state.phase) {
    case 'restoring':
      return <Screen title="正在恢复登录"><Loading /></Screen>;
    case 'signedOut':
      return <SignIn api={api} auth={auth} busy={state.busy} reason={state.reason} />;
    case 'onboarding':
      return <Screen title="完善个人资料" key={state.member.userId}>
        <ProfileForm busy={state.busy} onboarding save={auth.saveProfile} />
        <Action label="退出当前设备" secondary disabled={state.busy} onPress={() => { void auth.signOut(); }} />
      </Screen>;
    case 'suspended':
      return <SuspendedAccount auth={auth} busy={state.busy} />;
    case 'deleting':
      return <AccountDeletion auth={auth} busy={state.busy} pending />;
    case 'deletionLogin':
      return <SignIn api={api} auth={auth} busy={state.busy} reason="deletion_recovery" close={auth.closeDeletionLogin} />;
    case 'revoking':
      return <Screen title="正在退出当前设备">
        {state.busy ? <Loading /> : <Notice>{state.localLocked
          ? '暂未确认服务器退出。请联网后重试。'
          : '本机退出状态尚未保存。请解锁设备后重试。'}</Notice>}
        <Action label="重试退出" disabled={state.busy} onPress={() => { void auth.signOut(); }} />
      </Screen>;
    case 'unavailable':
      return <Screen title="暂时无法验证会话" detail="请检查网络或解锁设备后重试。">
        <Action label="重试" disabled={state.busy} onPress={() => { void auth.restore(); }} />
        {state.canSignOut ? <Action label="退出当前设备" secondary disabled={state.busy} onPress={() => { void auth.signOut(); }} /> : null}
      </Screen>;
    case 'signedIn':
      return <Workspace key={threads.memberScope} api={api} auth={auth} threads={threads.items}
        busy={state.busy} member={state.member} />;
  }
}

export default function App() {
  return <SafeAreaProvider>
    <StatusBar style="light" />
    {config ? <AuthApp settings={config} /> : <Screen title="尚未连接 CourseMate" detail="为此构建配置对应的 HTTPS API 地址。"><Notice>配置后重新启动 App。</Notice></Screen>}
  </SafeAreaProvider>;
}
