import { globSync } from 'node:fs';
import { parseCLI } from 'vitest/node';
import { CHAT_ENGINE_EXCLUDED_TEST_FILES } from './chat-engine-exclusions';
import { isRustChatEngine } from './chat-engine-mode';

const TEST_FILES = 'tests/**/*.test.ts';

export const isChatEngineSweep = process.env.TEST_CHAT_ENGINE_SWEEP === '1';

export const skippedChatEngineTestFiles: readonly string[] =
  isRustChatEngine && !isChatEngineSweep ? CHAT_ENGINE_EXCLUDED_TEST_FILES : [];

export function testFileFiltersOf(vitestArguments: readonly string[]): string[] {
  return parseCLI(['vitest', ...vitestArguments]).filter;
}

export function selectsOnlySkippedTestFiles(filters: readonly string[]): boolean {
  const selected = globSync(TEST_FILES).filter(
    (file) =>
      filters.length === 0 || filters.some((filter) => file.includes(filter.replace(/^\.\//, ''))),
  );
  return selected.length > 0 && selected.every((file) => skippedChatEngineTestFiles.includes(file));
}
