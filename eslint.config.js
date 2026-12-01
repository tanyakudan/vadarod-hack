//ESLint для всего репозитория. Форматирование отдано Prettier, здесь только смысл и стиль комментариев
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: ['**/node_modules/', '**/dist/', 'logs/', 'docs/'],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      //AGENTS.md, раздел 12: комментарий только //комментарий, без пробела после слэшей
      'spaced-comment': ['error', 'never'],
      //AGENTS.md, раздел 12: any запрещен, внешние данные идут через схему Zod
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['bank/**', 'agent/**', 'packages/**'],
    languageOptions: { globals: globals.node },
    rules: {
      //AGENTS.md, раздел 9: шаги пишутся только через packages/log
      'no-console': 'error',
    },
  },
  {
    files: ['web/src/**'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['web/public/sw.js'],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    //служебные скрипты печатают отчеты в терминал, им console можно.
    //Скрипты снимков передают функции в браузер через Playwright, поэтому им видны и document, и window
    files: ['scripts/**', '*.config.*', 'web/vite.config.ts'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
);
