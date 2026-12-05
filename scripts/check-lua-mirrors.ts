import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import ts from 'typescript';

interface NestLuaScript {
  nestFile: string;
  name: string;
  script: string | undefined;
}

const NEST_SOURCE_ROOT = 'src';
const NEST_ONLY_SCRIPTS = new Set([
  'src/redis/providers/redis-lock-store.ts ACQUIRE_SCRIPT',
  'src/redis/providers/redis-lock-store.ts RENEW_SCRIPT',
  'src/redis/providers/redis-lock-store.ts RELEASE_SCRIPT',
  'src/waiting-requests/providers/waiting-lines.ts COUNT_SCRIPT',
  'src/waiting-requests/providers/waiting-lines.ts DESCRIPTIONS_SCRIPT',
  'src/waiting-requests/providers/waiting-lines.ts LINES_SCRIPT',
]);
const RUST_SOURCE_ROOT = 'chat-engine/src';
const SCRIPT_NAME = /(?:^|_)SCRIPT$/;
const SCRIPT_SUFFIX = /_SCRIPT$/;

function snakeCase(kebabCase: string): string {
  return kebabCase.replaceAll('-', '_');
}

function idOf({ nestFile, name }: NestLuaScript): string {
  return `${nestFile} ${name}`;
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

function filesIn(directory: string, extension: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith(extension))
    .map((file) => `${directory}/${file}`)
    .toSorted();
}

function scriptsDeclaredIn(nestFile: string): NestLuaScript[] {
  const source = ts.createSourceFile(
    nestFile,
    readFileSync(nestFile, 'utf8'),
    ts.ScriptTarget.Latest,
  );
  const scripts: NestLuaScript[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const name = node.name.text;
      if (SCRIPT_NAME.test(name)) {
        const script =
          node.initializer !== undefined && ts.isNoSubstitutionTemplateLiteral(node.initializer)
            ? node.initializer.text
            : undefined;
        scripts.push({ nestFile, name, script });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return scripts;
}

const discovered = filesIn(NEST_SOURCE_ROOT, '.ts').flatMap(scriptsDeclaredIn);
const chatPathScripts = discovered.filter((script) => !NEST_ONLY_SCRIPTS.has(idOf(script)));
const problems: string[] = [];

for (const nestScript of chatPathScripts) {
  const rustFile = rustCopyOf(nestScript);
  if (nestScript.script === undefined) {
    problems.push(
      `${nestScript.nestFile}: ${nestScript.name} is not a plain template literal, so it cannot be compared with ${rustFile}. Write the script without \${} substitutions.`,
    );
    continue;
  }
  if (!existsSync(rustFile)) {
    problems.push(
      `${rustFile} is missing: copy ${nestScript.name} from ${nestScript.nestFile} into it unchanged (docs/chat-engine/lua-scripts.md).`,
    );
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

const expectedRustFiles = new Set(chatPathScripts.map(rustCopyOf));
for (const rustFile of filesIn(RUST_SOURCE_ROOT, '.lua')) {
  if (expectedRustFiles.has(rustFile)) continue;
  problems.push(
    `${rustFile}: no Nest script maps to it. Name the file by the rule in docs/chat-engine/lua-scripts.md.`,
  );
}

const discoveredIds = new Set(discovered.map(idOf));
for (const nestOnly of NEST_ONLY_SCRIPTS) {
  if (discoveredIds.has(nestOnly)) continue;
  problems.push(
    `${nestOnly}: listed in NEST_ONLY_SCRIPTS in scripts/check-lua-mirrors.ts but not found; remove the entry.`,
  );
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(
  `check-lua-mirrors: ${chatPathScripts.length} chat path Lua scripts match their Rust copies.`,
);
