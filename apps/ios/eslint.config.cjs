const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  { ignores: ['dist/**', 'ios/**', 'android/**', '.expo/**', '.npm-cache/**'] },
  expoConfig,
]);
