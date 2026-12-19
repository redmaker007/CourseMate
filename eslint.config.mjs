import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Expo 客户端使用自己的 ESLint 配置。
    "apps/ios/**",
    // 本地工作树和导出材料有独立的依赖与检查流程。
    "tmp/**",
    ".tmp/**",
    "output/**",
  ]),
]);

export default eslintConfig;
