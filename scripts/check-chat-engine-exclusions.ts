import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const EXCLUSIONS = 'tests/support/chat-engine-exclusions.ts';
const BASE_BRANCHES = ['main', 'origin/main'];
const TEST_FILE_ENTRY = /'(tests\/[^']+\.test\.ts)'/g;

function git(args: string[]): { ok: boolean; output: string } {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  return { ok: result.status === 0, output: result.stdout.trim() };
}

function fail(message: string): never {
  console.error(`check-chat-engine-exclusions: ${message}`);
  process.exit(1);
}

function excludedTestFilesIn(source: string): Set<string> {
  return new Set(Array.from(source.matchAll(TEST_FILE_ENTRY), ([, testFile]) => testFile));
}

function mergeBase(): string {
  for (const branch of BASE_BRANCHES) {
    const base = git(['merge-base', 'HEAD', branch]);
    if (base.ok && base.output !== '') return base.output;
  }
  return fail(
    `no merge base with ${BASE_BRANCHES.join(' or ')}; fetch main (fetch-depth: 0 in CI)`,
  );
}

const base = mergeBase();
const atBase = git(['show', `${base}:${EXCLUSIONS}`]);
if (!atBase.ok) {
  console.log(`check-chat-engine-exclusions: ${EXCLUSIONS} is new since main; nothing to compare.`);
  process.exit(0);
}

const excludedAtBase = excludedTestFilesIn(atBase.output);
const excludedNow = excludedTestFilesIn(readFileSync(`${ROOT}${EXCLUSIONS}`, 'utf8'));
const added = [...excludedNow].filter((testFile) => !excludedAtBase.has(testFile));

if (added.length > 0) {
  fail(
    [
      `${EXCLUSIONS} may only shrink (ADR 0114): make the Rust chat engine pass these tests instead of excluding them.`,
      ...added.map((testFile) => `  added: ${testFile}`),
    ].join('\n'),
  );
}

console.log(
  `check-chat-engine-exclusions: ${excludedNow.size} test files excluded, none added since main.`,
);
