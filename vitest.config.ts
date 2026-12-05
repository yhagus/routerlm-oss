import { configDefaults, defineConfig } from 'vitest/config';
import { isRustChatEngine } from './tests/support/chat-engine-mode';
import {
  selectsOnlySkippedTestFiles,
  skippedChatEngineTestFiles,
  testFileFiltersOf,
} from './tests/support/chat-engine-selection';

process.env.TEST_DATABASE_URL ??= 'postgres://routerlm:routerlm@localhost:5432/routerlm_test';

const RUST_CHAT_ENGINE_HOOK_TIMEOUT_MS = 120_000;
const junitReport = process.env.TEST_JUNIT_REPORT;

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['tests/**/*.test.ts'],
    exclude: [...configDefaults.exclude, '.claude/**', ...skippedChatEngineTestFiles],
    passWithNoTests: selectsOnlySkippedTestFiles(testFileFiltersOf(process.argv.slice(2))),
    ...(isRustChatEngine ? { hookTimeout: RUST_CHAT_ENGINE_HOOK_TIMEOUT_MS } : {}),
    ...(junitReport === undefined
      ? {}
      : { reporters: ['default', 'junit'], outputFile: { junit: junitReport } }),
    globalSetup: ['./tests/global-setup.ts'],
    fileParallelism: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
      ENCRYPTION_KEY: 'dGVzdC1vbmx5LWVuY3J5cHRpb24ta2V5LTMyLWJ5dGU=',
    },
  },
});
