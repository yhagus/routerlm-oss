import { computed, type ComputedRef } from 'vue';
import { DOCS_MESSAGES, type DocsLocale, type DocsMessageKey } from '~/lib/docsMessages';

const INDONESIAN_PREFIX = '/id';
const DOCS_ROOT = '/docs';
const INDONESIAN_DOCS_ROOT = `${INDONESIAN_PREFIX}${DOCS_ROOT}`;

const COLLECTIONS = { en: 'docs', id: 'docs_id' } as const satisfies Record<DocsLocale, string>;

function isUnder(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function docsLocaleOf(path: string): DocsLocale {
  return isUnder(path, INDONESIAN_DOCS_ROOT) ? 'id' : 'en';
}

export function docsPathIn(locale: DocsLocale, path: string): string {
  const englishPath = docsLocaleOf(path) === 'id' ? path.slice(INDONESIAN_PREFIX.length) : path;
  return locale === 'id' ? `${INDONESIAN_PREFIX}${englishPath}` : englishPath;
}

function docsPagePathOf(routePath: string): string {
  return routePath.replace(/\/+$/, '');
}

function splitFragment(href: string): { path: string; fragment: string } {
  const hashIndex = href.indexOf('#');
  return hashIndex === -1
    ? { path: href, fragment: '' }
    : { path: href.slice(0, hashIndex), fragment: href.slice(hashIndex) };
}

export function docsSitePathOf(contentHref: string): string {
  const { path, fragment } = splitFragment(contentHref);
  const pagePath = docsPagePathOf(path);
  if (isUnder(pagePath, INDONESIAN_DOCS_ROOT)) {
    return `${INDONESIAN_PREFIX}${pagePath.slice(INDONESIAN_DOCS_ROOT.length)}${fragment}`;
  }
  if (isUnder(pagePath, DOCS_ROOT)) {
    return `${pagePath.slice(DOCS_ROOT.length) || '/'}${fragment}`;
  }
  return contentHref;
}

function docsContentPathOfSitePath(sitePath: string): string {
  const pagePath = docsPagePathOf(sitePath);
  if (isUnder(pagePath, INDONESIAN_PREFIX)) {
    return `${INDONESIAN_DOCS_ROOT}${pagePath.slice(INDONESIAN_PREFIX.length)}`;
  }
  return `${DOCS_ROOT}${pagePath}`;
}

export function isDocsContentPath(path: string): boolean {
  return isUnder(path, DOCS_ROOT) || isUnder(path, INDONESIAN_DOCS_ROOT);
}

export function useDocsLocale(): {
  locale: ComputedRef<DocsLocale>;
  collection: ComputedRef<(typeof COLLECTIONS)[DocsLocale]>;
  docsRoot: ComputedRef<string>;
  contentPathOf: (routePath: string) => string;
  routePathOf: (contentHref: string) => string;
  t: (key: DocsMessageKey, values?: Record<string, string>) => string;
} {
  const route = useRoute();
  const { isDocsSite } = useRuntimeConfig().public;

  function contentPathOf(routePath: string): string {
    return isDocsSite ? docsContentPathOfSitePath(routePath) : docsPagePathOf(routePath);
  }

  function routePathOf(contentHref: string): string {
    return isDocsSite ? docsSitePathOf(contentHref) : contentHref;
  }

  const locale = computed(() => docsLocaleOf(contentPathOf(route.path)));
  const collection = computed(() => COLLECTIONS[locale.value]);
  const docsRoot = computed(() => routePathOf(docsPathIn(locale.value, DOCS_ROOT)));

  function t(key: DocsMessageKey, values: Record<string, string> = {}): string {
    return DOCS_MESSAGES[locale.value][key].replace(
      /\{(\w+)\}/g,
      (placeholder, name: string) => values[name] ?? placeholder,
    );
  }

  return { locale, collection, docsRoot, contentPathOf, routePathOf, t };
}
