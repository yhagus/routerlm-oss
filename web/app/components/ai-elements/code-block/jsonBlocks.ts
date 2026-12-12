export interface JsonBlock {
  start: number;
  end: number;
  label: string;
}

const KEY_PATTERN = /^\s*"((?:[^"\\]|\\.)*)"\s*:/;

function labelOf(openingLine: string): string {
  const key = KEY_PATTERN.exec(openingLine)?.[1];
  if (key !== undefined) return `"${key}" block`;
  return openingLine.trimEnd().endsWith('[') ? 'array' : 'object';
}

export function findJsonBlocks(code: string): JsonBlock[] {
  const lines = code.split('\n');
  const openLines: number[] = [];
  const outermostByStart = new Map<number, JsonBlock>();
  let line = 0;
  let inString = false;
  let escaped = false;

  for (const char of code) {
    if (char === '\n') {
      line += 1;
      inString = false;
      escaped = false;
    } else if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === '{' || char === '[') {
      openLines.push(line);
    } else if (char === '}' || char === ']') {
      const start = openLines.pop();
      const known = start === undefined ? undefined : outermostByStart.get(start);
      if (start !== undefined && start > 0 && start < line && (!known || known.end < line)) {
        outermostByStart.set(start, {
          start,
          end: line,
          label: labelOf(lines[start] ?? ''),
        });
      }
    }
  }

  return [...outermostByStart.values()].sort((first, second) => first.start - second.start);
}

export function innermostBlockByLine(
  blocks: JsonBlock[],
  lineCount: number,
): (JsonBlock | undefined)[] {
  const byLine = new Array<JsonBlock | undefined>(lineCount).fill(undefined);
  for (const block of blocks) {
    for (let index = block.start; index <= block.end; index += 1) byLine[index] = block;
  }
  return byLine;
}

export function jsonBlockText(code: string, block: JsonBlock): string {
  const lines = code.split('\n').slice(block.start, block.end + 1);
  const indent = /^\s*/.exec(lines[0] ?? '')?.[0].length ?? 0;
  return lines
    .map((each) => each.slice(Math.min(indent, /^\s*/.exec(each)?.[0].length ?? 0)))
    .join('\n')
    .replace(/,\s*$/, '');
}
