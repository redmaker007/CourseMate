import { useEffect, useEffectEvent } from 'react';
import { AppState } from 'react-native';
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network';

const isOnline = ({ isConnected, isInternetReachable }: NetworkState) =>
  isConnected === true && isInternetReachable !== false;

export function useResume(refresh: () => void) {
  const onResume = useEffectEvent(refresh);
  useEffect(() => {
    let online: boolean | undefined;
    let active = true;
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') onResume();
    });
    const network = addNetworkStateListener(state => {
      const previous = online;
      online = isOnline(state);
      if (previous === false && online && AppState.currentState === 'active') onResume();
    });
    void getNetworkStateAsync().then(state => {
      if (active) online ??= isOnline(state);
    }, () => undefined);
    return () => {
      active = false;
      app.remove();
      network.remove();
    };
  }, []);
}
