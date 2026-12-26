import js from '@eslint/js'
import ts from 'typescript-eslint'

const coreBans = [
  { group: ['node:*', 'electron', 'electron/*'], message: 'core runs in browsers and workers too.' },
]
export default ts.config(
  { ignores: ['**/dist/**', '.cache/**', '**/.tsbuild/**', '**/generated/**', 'spec/**', 'testdata/**', '**/release/**', '**/.builds/**', '.vercel/**', '.cache/**', '**/test-results/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    rules: {
      'no-undef': 'off', // TypeScript checks this
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-empty-object-type': 'off',
    },
  },
  {
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: coreBans }],
      'no-restricted-globals': ['error', 'window', 'document', 'navigator', 'localStorage', 'process', 'Buffer', 'require', 'fetch'],
    },
  },
  {
    files: ['packages/ui/src/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [...coreBans, { group: ['@tgcs/transports*', '@tgcs/services*'], message: 'The renderer talks to these over rpc.' }] }] },
  },
)
