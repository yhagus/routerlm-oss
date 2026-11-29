import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MIGRATIONS = 'drizzle';
const RELEASE_TAG_PATTERN = 'v[0-9]*';

function git(args: string[]): { ok: boolean; output: string } {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  return { ok: result.status === 0, output: result.stdout.trim() };
}

function fail(message: string): never {
  console.error(`check-frozen-migrations: ${message}`);
  process.exit(1);
}

const latestTag = git(['describe', '--tags', '--abbrev=0', `--match=${RELEASE_TAG_PATTERN}`]);
if (!latestTag.ok || latestTag.output === '') {
  fail(
    'no release tag found to compare against; fetch the tags (git fetch --tags, or fetch-depth: 0 in CI)',
  );
}
const tag = latestTag.output;

const changes = git(['diff', '--name-status', '--no-renames', tag, '--', MIGRATIONS]);
if (!changes.ok) {
  fail(`git diff against ${tag} failed`);
}

const touched = changes.output
  .split('\n')
  .filter((line) => line !== '')
  .map((line) => line.split('\t'))
  .filter(([status]) => status !== 'A')
  .map(([status, path]) => `${status === 'D' ? 'deleted' : 'changed'}: ${path}`);

if (touched.length > 0) {
  fail(
    [
      `migrations released in ${tag} or earlier are immutable (ADR 0109); fix a released migration with a new one instead.`,
      ...touched.map((line) => `  ${line}`),
    ].join('\n'),
  );
}

console.log(`check-frozen-migrations: every migration released up to ${tag} is unchanged.`);
