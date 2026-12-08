export function readConfig(environment: string | undefined, rawOrigin: string | undefined) {
  if (environment !== 'development' && environment !== 'preview' && environment !== 'production') return null;
  if (!rawOrigin || !/^https:\/\/[a-z\d.-]+(?::\d{1,5})?\/?$/i.test(rawOrigin)) return null;
  let url: URL;
  try {
    url = new URL(rawOrigin);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    return null;
  }
  // 本地开发（Metro）不连生产；首批内测的 preview 构建经负责人同意可连生产网站（2026-12-02）。
  if (environment === 'development' && url.hostname.toLowerCase().replace(/\.$/, '') === 'course-mate-three.vercel.app') return null;
  return { environment, origin: url.origin.toLowerCase() };
}

export const config = readConfig(
  process.env.EXPO_PUBLIC_COURSEMATE_ENV,
  process.env.EXPO_PUBLIC_COURSEMATE_API_ORIGIN,
);

// 生产迁移已确认，测试环境须先确认对应迁移再开启课程群举报。
export const courseReportsEnabled = config?.environment === 'production' ||
  process.env.EXPO_PUBLIC_COURSEMATE_COURSE_REPORTS === 'true';
