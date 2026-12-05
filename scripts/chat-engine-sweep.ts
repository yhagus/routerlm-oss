import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHAT_ENGINE_EXCLUDED_TEST_FILES } from '@tests/support/chat-engine-exclusions';
import { junitSuitesIn } from './junit-report';

const EXCLUSIONS = 'tests/support/chat-engine-exclusions.ts';

function exclusionsSource(testFiles: readonly string[]): string {
  if (testFiles.length === 0) {
    return 'export const CHAT_ENGINE_EXCLUDED_TEST_FILES: readonly string[] = [];\n';
  }
  const entries = testFiles.map((testFile) => `  '${testFile}',\n`).join('');
  return `export const CHAT_ENGINE_EXCLUDED_TEST_FILES: readonly string[] = [\n${entries}];\n`;
}

function failingTestFiles(reportFile: string): string[] | undefined {
  const suites = junitSuitesIn(reportFile);
  if (suites === undefined) return undefined;
  const passing = new Set(
    suites
      .filter((suite) => suite.tests > 0 && suite.failures === 0 && suite.errors === 0)
      .map((suite) => suite.file),
  );
  return CHAT_ENGINE_EXCLUDED_TEST_FILES.filter((testFile) => !passing.has(testFile));
}

if (CHAT_ENGINE_EXCLUDED_TEST_FILES.length === 0) {
  console.log(`chat-engine:sweep: ${EXCLUSIONS} is empty; nothing to sweep.`);
  process.exit(0);
}

const reportFolder = mkdtempSync(join(tmpdir(), 'routerlm-chat-engine-sweep-'));
const reportFile = join(reportFolder, 'junit.xml');
try {
  console.log(
    `chat-engine:sweep: running ${CHAT_ENGINE_EXCLUDED_TEST_FILES.length} excluded files on the Rust chat engine.`,
  );
  spawnSync('bun', ['scripts/test-docker.ts', ...CHAT_ENGINE_EXCLUDED_TEST_FILES], {
    stdio: 'inherit',
    env: {
      ...process.env,
      TEST_CHAT_ENGINE: 'rust',
      TEST_CHAT_ENGINE_SWEEP: '1',
      TEST_JUNIT_REPORT: reportFile,
    },
  });
  const stillFailing = failingTestFiles(reportFile);
  if (stillFailing === undefined) {
    console.error('chat-engine:sweep: vitest wrote no JUnit report; the list is unchanged.');
    process.exit(1);
  }
  writeFileSync(EXCLUSIONS, exclusionsSource(stillFailing));
  const nowPassing = CHAT_ENGINE_EXCLUDED_TEST_FILES.filter(
    (testFile) => !stillFailing.includes(testFile),
  );
  console.log(
    [
      `chat-engine:sweep: ${nowPassing.length} files now pass and left ${EXCLUSIONS}:`,
      ...nowPassing.map((testFile) => `  ${testFile}`),
      `chat-engine:sweep: ${stillFailing.length} files still fail and stay listed.`,
    ].join('\n'),
  );
} finally {
  rmSync(reportFolder, { recursive: true, force: true });
}
