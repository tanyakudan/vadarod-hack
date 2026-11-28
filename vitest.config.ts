//один прогон тестов на весь репозиторий: npm test. Тест лежит рядом с кодом, *.test.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{bank,agent,web,packages}/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    //пустые пакеты еще без тестов не должны ронять прогон, пока их не наполнят С16-С19
    passWithNoTests: true,
  },
});
