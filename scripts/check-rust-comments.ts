import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

interface Comment {
  file: string;
  line: number;
}

const DEFAULT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const CRATE = 'chat-engine';
const SOURCE_FOLDER = `${CRATE}/src`;
const TOML_FILES = [`${CRATE}/Cargo.toml`, `${CRATE}/rust-toolchain.toml`];
const HASH_LINE_FILES = [`${CRATE}/Dockerfile`, `${CRATE}/.dockerignore`, `${CRATE}/.gitignore`];
const HASH_LINE_COMMENT = /^\s*#/;
const DOCKERFILE_PARSER_DIRECTIVE = /^#\s*(?:syntax|escape|check)\s*=/;
const RAW_STRING_START = /^b?r(#*)"/;
const CHAR_LITERAL = /^b?'(?:[^'\\\n]|\\(?:[nrt0\\'"]|x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]{1,6}\}))'/;

function lineAt(source: string, index: number): number {
  return source.slice(0, index).split('\n').length;
}

function endOfQuoted(source: string, start: number, quote: string): number {
  let index = start;
  while (index < source.length) {
    if (source[index] === '\\') {
      index += 2;
      continue;
    }
    if (source.startsWith(quote, index)) return index + quote.length;
    index += 1;
  }
  return source.length;
}

function endOfBlockComment(source: string, start: number): number {
  let depth = 0;
  let index = start;
  while (index < source.length) {
    if (source.startsWith('/*', index)) {
      depth += 1;
      index += 2;
    } else if (source.startsWith('*/', index)) {
      depth -= 1;
      index += 2;
      if (depth === 0) return index;
    } else {
      index += 1;
    }
  }
  return source.length;
}

function isIdentifierCharacter(character: string | undefined): boolean {
  return character !== undefined && /\w/.test(character);
}

function rustCommentLines(source: string): number[] {
  const lines: number[] = [];
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index, index + 16);
    const startsToken = !isIdentifierCharacter(source[index - 1]);
    const rawString = startsToken ? RAW_STRING_START.exec(rest) : null;
    if (rawString) {
      const closing = `"${rawString[1]}`;
      const closingAt = source.indexOf(closing, index + rawString[0].length);
      index = closingAt === -1 ? source.length : closingAt + closing.length;
    } else if (source.startsWith('//', index)) {
      lines.push(lineAt(source, index));
      const lineEnd = source.indexOf('\n', index);
      index = lineEnd === -1 ? source.length : lineEnd;
    } else if (source.startsWith('/*', index)) {
      lines.push(lineAt(source, index));
      index = endOfBlockComment(source, index);
    } else if (source[index] === '"') {
      index = endOfQuoted(source, index + 1, '"');
    } else if (startsToken && CHAR_LITERAL.test(source.slice(index, index + 14))) {
      index += CHAR_LITERAL.exec(source.slice(index, index + 14))?.[0].length ?? 1;
    } else {
      index += 1;
    }
  }
  return lines;
}

function tomlCommentLines(source: string): number[] {
  const lines: number[] = [];
  let index = 0;
  while (index < source.length) {
    if (source.startsWith('"""', index)) {
      index = endOfQuoted(source, index + 3, '"""');
    } else if (source.startsWith("'''", index)) {
      const closingAt = source.indexOf("'''", index + 3);
      index = closingAt === -1 ? source.length : closingAt + 3;
    } else if (source[index] === '"') {
      index = endOfQuoted(source, index + 1, '"');
    } else if (source[index] === "'") {
      const closingAt = source.indexOf("'", index + 1);
      index = closingAt === -1 ? source.length : closingAt + 1;
    } else if (source[index] === '#') {
      lines.push(lineAt(source, index));
      const lineEnd = source.indexOf('\n', index);
      index = lineEnd === -1 ? source.length : lineEnd;
    } else {
      index += 1;
    }
  }
  return lines;
}

function hashLineCommentLines(source: string): number[] {
  return source
    .split('\n')
    .flatMap((line, index) =>
      HASH_LINE_COMMENT.test(line) && !DOCKERFILE_PARSER_DIRECTIVE.test(line) ? [index + 1] : [],
    );
}

function commentsInFiles(
  root: string,
  files: readonly string[],
  commentLinesOf: (source: string) => number[],
): Comment[] {
  return files
    .filter((file) => existsSync(`${root}${file}`))
    .flatMap((file) =>
      commentLinesOf(readFileSync(`${root}${file}`, 'utf8')).map((line) => ({ file, line })),
    );
}

function rustFilesIn(root: string): string[] {
  return readdirSync(`${root}${SOURCE_FOLDER}`, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.rs'))
    .map((file) => `${SOURCE_FOLDER}/${file}`)
    .toSorted();
}

function commentsIn(root: string): Comment[] {
  return [
    ...commentsInFiles(root, rustFilesIn(root), rustCommentLines),
    ...commentsInFiles(root, TOML_FILES, tomlCommentLines),
    ...commentsInFiles(root, HASH_LINE_FILES, hashLineCommentLines),
  ];
}

const root =
  process.argv[2] === undefined ? DEFAULT_ROOT : `${process.argv[2].replace(/\/$/, '')}/`;
const comments = commentsIn(root);

if (comments.length > 0) {
  const linesByFile = new Map<string, number[]>();
  for (const { file, line } of comments) {
    linesByFile.set(file, [...(linesByFile.get(file) ?? []), line]);
  }
  console.error(
    [
      `check-rust-comments: ${comments.length} comments in ${linesByFile.size} files of ${CRATE}/. The crate carries no comments (ADR 0042): say it with a name, a type or a test, or record the decision in an ADR.`,
      ...Array.from(linesByFile, ([file, lines]) => `  ${file}:${lines.join(',')}`),
    ].join('\n'),
  );
  process.exit(1);
}
console.log(`check-rust-comments: no comments in ${CRATE}/.`);
