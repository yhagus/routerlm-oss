import { computed } from 'vue';

export function useDocsPage() {
  const route = useRoute();
  const { collection, contentPathOf } = useDocsLocale();
  const pagePath = computed(() => contentPathOf(route.path));

  const { data: page, status } = useAsyncData(
    () => `docs-page-${pagePath.value}`,
    () => queryCollection(collection.value).path(pagePath.value).first(),
    { lazy: true },
  );

  return { pagePath, page, status };
}
