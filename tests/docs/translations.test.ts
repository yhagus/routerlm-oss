import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';
import {
  codeBlocksOf,
  type DocsPage,
  DOCS_ID_DIRECTORY,
  groupOf,
  unexpectedProviderNames,
  readDocsPages,
  titleOf,
} from '@tests/support/docs-examples';

const englishPages = readDocsPages();
const indonesianPages = readDocsPages(DOCS_ID_DIRECTORY);

function examplesOf(page: DocsPage): { language: string; code: string }[] {
  return codeBlocksOf(page).map(({ language, code }) => ({ language, code }));
}

function blockMarkersOf(page: DocsPage): string[] {
  return page.markdown.split('\n').filter((line) => line.startsWith('::'));
}

function iconOf(page: DocsPage): string | undefined {
  return /^icon:\s*(\S+)\s*$/m.exec(page.markdown)?.[1];
}

describe('Indonesian client documentation', () => {
  it('translates every English page and adds none', () => {
    expect(indonesianPages.map((page) => page.fileName)).toEqual(
      englishPages.map((page) => page.fileName),
    );
  });

  describe.each(englishPages.map((page) => [page.fileName, page] as const))(
    '%s',
    (fileName, english) => {
      const indonesian = indonesianPages.find((page) => page.fileName === fileName);

      it('keeps the English examples, unchanged and in order', () => {
        expect(indonesian && examplesOf(indonesian)).toEqual(examplesOf(english));
      });

      it('groups the examples into the same tabs', () => {
        expect(indonesian && blockMarkersOf(indonesian)).toEqual(blockMarkersOf(english));
      });

      it("keeps the page's icon", () => {
        expect(indonesian && iconOf(indonesian)).toBe(iconOf(english));
      });

      it('links to Indonesian pages', () => {
        expect(indonesian?.markdown).not.toMatch(/\]\(\/docs(\/|\)|#)/);
      });
    },
  );

  it('names no Provider in prose, beyond the one a Providers page is about', async () => {
    const providerNames = (await loadCatalog(CATALOG_DIRECTORY)).map((provider) => provider.name);
    const named = indonesianPages.flatMap((page) => {
      return unexpectedProviderNames(page, providerNames).map(
        (name) => `${page.fileName}: ${name}`,
      );
    });
    expect(named).toEqual([]);
  });

  it('gives every Provider page the same group and its own Provider in both languages', () => {
    const providerPages = englishPages.filter(
      (page, index) =>
        groupOf(page) === 'Providers' || groupOf(indonesianPages[index] ?? page) === 'Providers',
    );

    const mismatched = providerPages.flatMap((page) => {
      const indonesian = indonesianPages.find(({ fileName }) => fileName === page.fileName);
      const indonesianGroup = indonesian === undefined ? undefined : groupOf(indonesian);
      const sameTitle = indonesian !== undefined && titleOf(indonesian) === titleOf(page);
      return groupOf(page) === 'Providers' && indonesianGroup === 'Providers' && sameTitle
        ? []
        : [`${page.fileName}: ${indonesianGroup} / ${titleOf(page)}`];
    });

    expect(mismatched).toEqual([]);
  });
});
