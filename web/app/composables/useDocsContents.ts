import { computed, type ComputedRef } from 'vue';

export interface DocsContentsEntry {
  path: string;
  title: string;
  number: number;
  group?: string;
}

export interface DocsContentsGroup {
  label: string | null;
  entries: DocsContentsEntry[];
}

export function formatPageNumber(pageNumber: number): string {
  return String(pageNumber).padStart(2, '0');
}

function pageNumberOf(stem: string): number {
  const fileName = stem.split('/').at(-1) ?? '';
  return Number.parseInt(fileName, 10);
}

function byReadingOrder(first: { stem: string }, second: { stem: string }): number {
  return pageNumberOf(first.stem) - pageNumberOf(second.stem);
}

export function useDocsContents(): {
  pages: ComputedRef<DocsContentsEntry[]>;
  groups: ComputedRef<DocsContentsGroup[]>;
  isLoading: ComputedRef<boolean>;
  currentPage: ComputedRef<DocsContentsEntry | null>;
  pageCount: ComputedRef<number>;
  pageCounter: ComputedRef<string | null>;
} {
  const route = useRoute();
  const { locale, collection, contentPathOf, routePathOf } = useDocsLocale();

  const { data, status } = useAsyncData(
    () => `docs-contents-${locale.value}`,
    () => queryCollection(collection.value).select('title', 'path', 'stem', 'group').all(),
    { lazy: true },
  );

  const pages = computed(() =>
    (data.value ?? []).toSorted(byReadingOrder).map((page, index) => ({
      path: routePathOf(page.path),
      title: page.title,
      number: index + 1,
      group: page.group,
    })),
  );
  const groups = computed(() => {
    const grouped: DocsContentsGroup[] = [];
    for (const page of pages.value) {
      const label = page.group ?? null;
      const last = grouped.at(-1);
      if (last && last.label === label) last.entries.push(page);
      else grouped.push({ label, entries: [page] });
    }
    return grouped;
  });
  const currentRoutePath = computed(() => routePathOf(contentPathOf(route.path)));
  const currentPage = computed(
    () => pages.value.find((page) => page.path === currentRoutePath.value) ?? null,
  );

  const pageCount = computed(() => pages.value.length);
  const pageCounter = computed(() =>
    currentPage.value
      ? `${formatPageNumber(currentPage.value.number)} / ${formatPageNumber(pageCount.value)}`
      : null,
  );

  return {
    pages,
    groups,
    isLoading: computed(() => status.value === 'pending' && !data.value),
    currentPage,
    pageCount,
    pageCounter,
  };
}
