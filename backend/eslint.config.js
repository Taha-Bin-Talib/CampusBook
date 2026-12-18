import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', 'prisma/migrations/**'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...globals.node } },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_' }] },
  },
];
