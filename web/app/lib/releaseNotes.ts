import { compareVersions, validateStrict } from 'compare-versions';

const headings = {
  en: ["What's new", 'Improvements', 'Fixes', 'Action required', 'Coming to an end'],
  id: ['Fitur baru', 'Peningkatan', 'Perbaikan', 'Tindakan yang diperlukan', 'Akan dihentikan'],
};

export interface NoteSection {
  heading: string;
  action: boolean;
  items: string[];
  images: { alt: string; src: string }[];
}

function parseSections(lines: string[], language: keyof typeof headings) {
  const sections: NoteSection[] = [];
  const allowed = headings[language];
  for (const line of lines) {
    const heading = line.slice(3);
    if (line.startsWith('## ') && allowed.includes(heading)) {
      if (sections.some((section) => section.heading === heading))
        throw new Error('Duplicate section ' + heading);
      sections.push({ heading, action: heading === allowed[3], items: [], images: [] });
      continue;
    }
    const section = sections.at(-1);
    if (!section) throw new Error('Expected a section heading before ' + line);
    const image = /^!\[([^\]]+)\]\((\/updates\/[\w-]+\.(?:png|jpg|webp|gif))\)$/.exec(line);
    if (image && image[1]?.trim() && image[2])
      section.images.push({ alt: image[1], src: image[2] });
    else if (line.startsWith('- ')) section.items.push(line.slice(2));
    else throw new Error('Invalid release note line: ' + line);
  }
  if (!sections.length || sections.some((section) => !section.items.length))
    throw new Error('Missing ' + language + ' release text');
  return sections;
}

export function parseNote(raw: string) {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  function expectLine(expected: string) {
    if (lines.shift() !== expected) throw new Error('Expected ' + expected);
  }
  function field(name: string) {
    const line = lines.shift();
    const value = line?.slice(name.length + 1).trim();
    if (!line?.startsWith(name + ': ') || !value) throw new Error('Expected ' + name);
    return value;
  }
  expectLine('---');
  const version = field('version');
  const date = field('date');
  if (!validateStrict(version) || compareVersions(version, '6.0.0') < 0)
    throw new Error('Invalid release version ' + version);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).toISOString().slice(0, 10) !== date)
    throw new Error('Invalid release date ' + date);
  const title = field('title');
  const summary = field('summary');
  const titleId = field('titleId');
  const summaryId = field('summaryId');
  expectLine('---');
  expectLine('# English');
  const boundary = lines.indexOf('# Bahasa Indonesia');
  if (boundary < 0) throw new Error('Missing Bahasa Indonesia');
  const en = parseSections(lines.slice(0, boundary), 'en');
  const id = parseSections(lines.slice(boundary + 1), 'id');
  if (
    en.length !== id.length ||
    en.some((s, i) => {
      const other = id[i];
      return (
        !other ||
        headings.en.indexOf(s.heading) !== headings.id.indexOf(other.heading) ||
        s.items.length !== other.items.length
      );
    })
  )
    throw new Error('Translations must cover the same sections and bullets');
  return {
    version,
    date,
    en: { title, summary, sections: en },
    id: { title: titleId, summary: summaryId, sections: id },
  };
}

export type ReleaseNote = ReturnType<typeof parseNote>;
