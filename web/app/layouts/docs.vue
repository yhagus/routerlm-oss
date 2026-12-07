<script setup lang="ts">
import '@fontsource-variable/jetbrains-mono';
import '~/assets/css/docs.css';
import { X } from '@lucide/vue';
import { nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import type { DocsLocale } from '~/lib/docsMessages';

const route = useRoute();
const { locale, contentPathOf, routePathOf, t } = useDocsLocale();

const search = useTemplateRef<{ open: () => void }>('search');
const contentsCloseButton = useTemplateRef<HTMLButtonElement>('contentsCloseButton');
const isContentsOpen = shallowRef(false);
let contentsOpenedFrom: HTMLElement | null = null;

function openContents(): void {
  contentsOpenedFrom =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  isContentsOpen.value = true;
  void nextTick(() => contentsCloseButton.value?.focus());
}

function closeContents(): void {
  if (!isContentsOpen.value) return;
  isContentsOpen.value = false;
  contentsOpenedFrom?.focus();
  contentsOpenedFrom = null;
}

watch(
  () => route.path,
  () => (isContentsOpen.value = false),
);

function handleContentsKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeContents();
}

const origin = useRequestURL().origin;
const pageUrlIn = (target: DocsLocale): string =>
  `${origin}${routePathOf(docsPathIn(target, contentPathOf(route.path)))}`;
useHead({
  htmlAttrs: { lang: locale },
  link: () => [
    { rel: 'alternate', hreflang: 'en', href: pageUrlIn('en') },
    { rel: 'alternate', hreflang: 'id', href: pageUrlIn('id') },
    { rel: 'alternate', hreflang: 'x-default', href: pageUrlIn('en') },
  ],
});
</script>

<template>
  <div class="datasheet">
    <DocsRunningHead @open-search="search?.open()" @open-contents="openContents" />
    <div class="datasheet__body">
      <div v-if="isContentsOpen" class="datasheet__scrim" @click="closeContents" />
      <aside
        class="datasheet__contents"
        :class="{ 'datasheet__contents--open': isContentsOpen }"
        @keydown="handleContentsKeydown"
      >
        <div class="datasheet__sheet-head">
          <span class="datasheet__sheet-title">{{ t('contents') }}</span>
          <button
            ref="contentsCloseButton"
            class="icon-button"
            type="button"
            :aria-label="t('closeContents')"
            @click="closeContents"
          >
            <X :size="18" :stroke-width="1.8" aria-hidden="true" />
          </button>
        </div>
        <DocsContents @section-picked="closeContents" />
        <div class="datasheet__sheet-settings">
          <DocsLanguageSwitch />
          <DocsThemeToggle />
          <DocsAccountLink />
        </div>
      </aside>
      <main class="datasheet__main">
        <slot />
      </main>
    </div>
    <DocsSearch ref="search" />
  </div>
</template>
