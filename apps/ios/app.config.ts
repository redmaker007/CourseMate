import type { ExpoConfig } from 'expo/config';

const production = process.env.EXPO_PUBLIC_COURSEMATE_ENV === 'production';

const config: ExpoConfig = {
  name: production ? 'CourseMate' : 'CourseMate 测试版',
  slug: 'coursemate-ios',
  owner: 'coursemate89s-team',
  version: '0.1.0',
  platforms: ['ios'],
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: production ? 'com.coursemate.ios' : 'com.coursemate.ios.development',
    supportsTablet: false,
  },
  plugins: ['expo-secure-store', 'expo-dev-client'],
  extra: {
    eas: { projectId: 'ffa7cfd5-4efb-420a-94ce-4dfef777192f' },
  },
};

export default config;
