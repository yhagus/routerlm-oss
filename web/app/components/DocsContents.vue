<script setup lang="ts">
import { ChevronDown } from '@lucide/vue';
import { computed, shallowRef } from 'vue';
import { pickHeading } from '~/composables/useActiveHeading';
import { formatPageNumber, type DocsContentsGroup } from '~/composables/useDocsContents';

const emit = defineEmits<{ sectionPicked: [] }>();

const { t } = useDocsLocale();
const { groups, isLoading, currentPage } = useDocsContents();
const { page } = useDocsPage();

const sections = computed(() =>
  (page.value?.body.toc?.links ?? []).map((link) => ({
    id: link.id,
    text: link.text,
    childIds: (link.children ?? []).map((child) => child.id),
  })),
);
const headingIds = computed(() =>
  sections.value.flatMap((section) => [section.id, ...section.childIds]),
);
const activeHeadingId = useActiveHeading(headingIds);

const closedGroups = shallowRef(new Set<string>());
function isGroupOpen(label: string): boolean {
  return !closedGroups.value.has(label);
}
function toggleGroup(label: string): void {
  const next = new Set(closedGroups.value);
  if (next.has(label)) next.delete(label);
  else next.add(label);
  closedGroups.value = next;
}
function groupKey(group: DocsContentsGroup): string {
  return group.label ?? group.entries[0]?.path ?? '';
}
function groupPagesId(label: string): string {
  const slug = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `ds-contents-group-${slug || 'pages'}`;
}

function handleSectionClick(id: string): void {
  pickHeading(id);
  emit('sectionPicked');
}

function isActiveSection(section: { id: string; childIds: string[] }): boolean {
  const activeId = activeHeadingId.value;
  return activeId !== null && (section.id === activeId || section.childIds.includes(activeId));
}
</script>

<template>
  <nav class="ds-contents" :aria-label="t('contents')">
    <p class="ds-contents__label" aria-hidden="true">{{ t('contents') }}</p>
    <p v-if="isLoading" class="ds-contents__status">{{ t('loading') }}</p>
    <ol class="ds-contents__pages">
      <li v-for="group in groups" :key="groupKey(group)" class="ds-contents__group">
        <button
          v-if="group.label"
          class="ds-contents__group-toggle"
          type="button"
          :aria-expanded="isGroupOpen(group.label)"
          :aria-controls="groupPagesId(group.label)"
          :aria-label="`${formatPageNumber(group.entries[0]?.number ?? 0)} ${group.label}`"
          @click="toggleGroup(group.label)"
        >
          <span class="ds-contents__number">{{
            formatPageNumber(group.entries[0]?.number ?? 0)
          }}</span>
          <span class="ds-contents__group-label">{{ group.label }}</span>
          <ChevronDown
            class="ds-contents__group-chevron"
            :class="{ 'ds-contents__group-chevron--closed': !isGroupOpen(group.label) }"
            :size="13"
            :stroke-width="2"
            aria-hidden="true"
          />
        </button>
        <ol
          v-show="!group.label || isGroupOpen(group.label)"
          :id="group.label ? groupPagesId(group.label) : undefined"
          class="ds-contents__group-pages"
          :class="{ 'ds-contents__group-pages--plain': !group.label }"
        >
          <li v-for="entry in group.entries" :key="entry.path">
            <NuxtLink
              :to="entry.path"
              class="ds-contents__page"
              active-class=""
              exact-active-class="ds-contents__page--current"
            >
              <span v-if="!group.label" class="ds-contents__number">{{
                formatPageNumber(entry.number)
              }}</span>
              <span>{{ entry.title }}</span>
            </NuxtLink>
            <ol
              v-if="entry.path === currentPage?.path && sections.length > 0"
              class="ds-contents__sections"
            >
              <li v-for="(section, index) in sections" :key="section.id">
                <a
                  :href="`#${section.id}`"
                  class="ds-contents__section"
                  :class="{ 'ds-contents__section--active': isActiveSection(section) }"
                  :aria-current="isActiveSection(section) ? 'location' : undefined"
                  @click.prevent="handleSectionClick(section.id)"
                >
                  <span class="ds-contents__number">{{ entry.number }}.{{ index + 1 }}</span>
                  <span>{{ section.text }}</span>
                </a>
              </li>
            </ol>
          </li>
        </ol>
      </li>
    </ol>
  </nav>
</template>
