import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { compareVersions } from 'compare-versions';
import { parseNote } from '../app/lib/releaseNotes';
import { version } from '../package.json';

const history = new Map<string, string>();
const changelog = readFileSync('../CHANGELOG.md', 'utf8');
for (const [, tag, date] of changelog.matchAll(/^# v(\S+) \((\d{4}-\d{2}-\d{2})\)$/gm)) {
  if (compareVersions(tag, '6.0.0') >= 0) history.set(tag, date);
}
if (!history.has(version)) throw new Error('Missing changelog entry for ' + version);
const folder = 'content/updates';
for (const filename of readdirSync(folder).filter((f) => f.endsWith('.md'))) {
  const file = folder + '/' + filename;
  try {
    const note = parseNote(readFileSync(file, 'utf8'));
    if (
      filename !== note.version + '.md' ||
      history.get(note.version) !== note.date ||
      compareVersions(note.version, version) > 0
    )
      throw new Error(
        'Check filename, version and publication date against CHANGELOG.md and web/package.json',
      );
    for (const section of [...note.en.sections, ...note.id.sections]) {
      for (const image of section.images)
        if (!existsSync('public' + image.src)) throw new Error('Missing ' + image.src);
    }
    history.delete(note.version);
  } catch (error) {
    throw new Error(file + ': ' + String(error));
  }
}
if (history.size)
  throw new Error('Missing Dashboard Release Notes for ' + [...history.keys()].join(', '));
console.log('Dashboard Release Notes match the changelog through v' + version);
