import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  selectsOnlySkippedTestFiles,
  testFileFiltersOf,
} from '@tests/support/chat-engine-selection';
import { junitSuitesIn, testsRunIn } from './junit-report';

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

const dbPort = await freePort();
const redisPort = await freePort();
const PROJECT = `routerlm-oss-test-${process.pid}`;
const COMPOSE = ['compose', '-p', PROJECT, '-f', 'docker-compose.test.yml'];
const COMPOSE_ENV = {
  ...process.env,
  TEST_DB_PORT: String(dbPort),
  TEST_REDIS_PORT: String(redisPort),
};
const VITEST_ARGUMENTS = process.argv.slice(2);
const reportFolder = mkdtempSync(join(tmpdir(), 'routerlm-test-docker-'));
const JUNIT_REPORT = process.env.TEST_JUNIT_REPORT ?? join(reportFolder, 'junit.xml');
const TEST_ENV = {
  TEST_JUNIT_REPORT: JUNIT_REPORT,
  DATABASE_URL: `postgres://routerlm:routerlm@localhost:${dbPort}/routerlm`,
  TEST_DATABASE_URL: `postgres://routerlm:routerlm@localhost:${dbPort}/routerlm_test`,
  REDIS_URL: `redis://localhost:${redisPort}`,
  ENCRYPTION_KEY: 'dGVzdC1vbmx5LWVuY3J5cHRpb24ta2V5LTMyLWJ5dGU=',
};

function run(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): number {
  const result = spawnSync(command, args, { stdio: 'inherit', env });
  if (result.error) {
    throw new Error(`could not run ${command} ${args.join(' ')}`, { cause: result.error });
  }
  return result.status ?? 1;
}

function runTests(): number {
  const upStatus = run('docker', [...COMPOSE, 'up', '-d', '--wait'], COMPOSE_ENV);
  if (upStatus !== 0) {
    console.error('test:docker: the test services did not become healthy.');
    return upStatus;
  }
  const testStatus = run('bun', ['run', 'test', ...VITEST_ARGUMENTS], {
    ...process.env,
    ...TEST_ENV,
  });
  return testStatus === 0 ? statusAfterCountingTests() : testStatus;
}

function statusAfterCountingTests(): number {
  const suites = junitSuitesIn(JUNIT_REPORT);
  if (suites === undefined || testsRunIn(suites) > 0) return 0;
  if (selectsOnlySkippedTestFiles(testFileFiltersOf(VITEST_ARGUMENTS))) {
    console.log('test:docker: every selected file is excluded on the Rust chat engine.');
    return 0;
  }
  console.error('test:docker: vitest ran 0 tests; check the file filters and -t pattern.');
  return 1;
}

process.on('SIGINT', () => {});

function tearDown(): void {
  const result = spawnSync('docker', [...COMPOSE, 'down', '--volumes', '--remove-orphans'], {
    env: COMPOSE_ENV,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    process.stderr.write(result.stdout + result.stderr);
    console.error('test:docker: could not remove the test services.');
  }
}

let exitCode = 1;
try {
  exitCode = runTests();
} finally {
  tearDown();
  rmSync(reportFolder, { recursive: true, force: true });
}
console.log(`test:docker: tests ${exitCode === 0 ? 'passed' : `failed (exit ${exitCode})`}.`);
process.exit(exitCode);
