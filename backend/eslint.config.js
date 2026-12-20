import js from '@eslint/js';
import ts from 'typescript-eslint';

export default [
  {
    ignores: [
      '**/dist/**',
      'src/generated/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: { '@typescript-eslint/consistent-type-imports': 'error' },
  },
];
