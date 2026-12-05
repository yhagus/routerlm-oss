import { existsSync, readFileSync } from 'node:fs';

export interface JunitSuite {
  file: string;
  tests: number;
  failures: number;
  errors: number;
  skipped: number;
}

const TEST_SUITE_TAG = /<testsuite\s[^>]*>/g;

function attributeOf(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
}

function countOf(tag: string, name: string): number {
  return Number(attributeOf(tag, name) ?? 0);
}

export function junitSuitesIn(reportFile: string): JunitSuite[] | undefined {
  if (!existsSync(reportFile)) return undefined;
  return Array.from(readFileSync(reportFile, 'utf8').matchAll(TEST_SUITE_TAG), ([tag]) => ({
    file: attributeOf(tag, 'name') ?? '',
    tests: countOf(tag, 'tests'),
    failures: countOf(tag, 'failures'),
    errors: countOf(tag, 'errors'),
    skipped: countOf(tag, 'skipped'),
  }));
}

export function testsRunIn(suites: readonly JunitSuite[]): number {
  return suites.reduce((total, suite) => total + suite.tests - suite.skipped, 0);
}
