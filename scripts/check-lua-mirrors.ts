import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import {
  DESCRIBE_WAITER_SCRIPT,
  RENEW_SCRIPT,
  TAKE_SCRIPT,
} from '@/inference/providers/concurrency-slots';
import { WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT } from '@/inference/providers/affinity-store';
import { INCREMENT_SCRIPT } from '@/libs/providers/redis-throttler-storage';

interface NestLuaScript {
  nestFile: string;
  name: string;
  script: string;
}

const CHAT_PATH_SCRIPTS: NestLuaScript[] = [
  {
    nestFile: 'src/libs/providers/redis-throttler-storage.ts',
    name: 'INCREMENT_SCRIPT',
    script: INCREMENT_SCRIPT,
  },
  {
    nestFile: 'src/inference/providers/concurrency-slots.ts',
    name: 'TAKE_SCRIPT',
    script: TAKE_SCRIPT,
  },
  {
    nestFile: 'src/inference/providers/concurrency-slots.ts',
    name: 'RENEW_SCRIPT',
    script: RENEW_SCRIPT,
  },
  {
    nestFile: 'src/inference/providers/concurrency-slots.ts',
    name: 'DESCRIBE_WAITER_SCRIPT',
    script: DESCRIBE_WAITER_SCRIPT,
  },
  {
    nestFile: 'src/inference/providers/affinity-store.ts',
    name: 'WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT',
    script: WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT,
  },
];

const RUST_SOURCE_ROOT = 'chat-engine/src';
const SCRIPT_SUFFIX = /_SCRIPT$/;

function snakeCase(kebabCase: string): string {
  return kebabCase.replaceAll('-', '_');
}

function rustCopyOf({ nestFile, name }: NestLuaScript): string {
  const directory = `${RUST_SOURCE_ROOT}/${snakeCase(dirname(nestFile).replace(/^src\//, ''))}`;
  const file = snakeCase(basename(nestFile, '.ts'));
  const script = name.replace(SCRIPT_SUFFIX, '').toLowerCase();
  return `${directory}/lua/${file}_${script}.lua`;
}

function withoutOuterNewlines(script: string): string {
  return script.replace(/^\n/, '').replace(/\n$/, '');
}

function luaFilesIn(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.lua'))
    .map((file) => `${directory}/${file}`);
}

const problems: string[] = [];
const notPortedYet: string[] = [];

for (const nestScript of CHAT_PATH_SCRIPTS) {
  const declaration = `export const ${nestScript.name} = `;
  if (!readFileSync(nestScript.nestFile, 'utf8').includes(declaration)) {
    problems.push(`${nestScript.nestFile}: no \`${declaration}\` found.`);
    continue;
  }
  const rustFile = rustCopyOf(nestScript);
  if (!existsSync(rustFile)) {
    notPortedYet.push(`${rustFile} (${nestScript.nestFile} ${nestScript.name})`);
    continue;
  }
  if (
    withoutOuterNewlines(readFileSync(rustFile, 'utf8')) !== withoutOuterNewlines(nestScript.script)
  ) {
    problems.push(
      `${rustFile} differs from ${nestScript.name} in ${nestScript.nestFile}. Copy the Nest script into the Rust file unchanged.`,
    );
  }
}

const expectedRustFiles = new Set(CHAT_PATH_SCRIPTS.map(rustCopyOf));
for (const rustFile of luaFilesIn(RUST_SOURCE_ROOT)) {
  if (expectedRustFiles.has(rustFile)) continue;
  problems.push(
    `${rustFile}: no Nest script maps to it. Add the Nest constant to CHAT_PATH_SCRIPTS in scripts/check-lua-mirrors.ts, or name the file by the rule in docs/chat-engine/lua-scripts.md.`,
  );
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
for (const rustFile of notPortedYet) {
  console.log(`check-lua-mirrors: not ported yet: ${rustFile}`);
}
const portedCount = CHAT_PATH_SCRIPTS.length - notPortedYet.length;
console.log(
  `check-lua-mirrors: ${portedCount} of ${CHAT_PATH_SCRIPTS.length} chat path Lua scripts are ported and match Nest.`,
);
