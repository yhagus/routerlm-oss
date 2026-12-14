<script setup lang="ts">
import { ChevronDown, Search } from '@lucide/vue';
const route = useRoute();
const { t, language, releases, latest, markSeen } = useReleaseNotes();
const search = ref('');
const major = ref('all');
const expanded = ref(new Set<string>());
const missing = ref(false);
const base = useRequestURL().origin + '/updates#v';
const options = computed(() => [
  { value: 'all', label: t.value.versions },
  ...[...new Set(releases.value.map((r) => r.version.split('.')[0] ?? ''))].map((value) => ({
    value,
    label: 'v' + value + '.x',
  })),
]);
const results = computed(() => {
  const term = search.value.trim().toLowerCase();
  return releases.value.filter((note) => {
    if (major.value !== 'all' && !note.version.startsWith(major.value + '.')) return false;
    return (
      !term ||
      [
        'v' + note.version,
        note.title,
        note.summary,
        ...note.sections.flatMap((section) => [section.heading, ...section.items]),
      ]
        .join(' ')
        .toLowerCase()
        .includes(term)
    );
  });
});
function toggle(version: string) {
  if (expanded.value.delete(version)) return;
  expanded.value.add(version);
  if (version === latest.value?.version) void markSeen();
}
async function openTarget() {
  search.value = '';
  major.value = 'all';
  const hash = route.hash;
  const target = hash ? releases.value.find((r) => '#v' + r.version === hash) : latest.value;
  missing.value = !target;
  expanded.value.clear();
  if (!target) return;
  toggle(target.version);
  if (hash) {
    await nextTick();
    document.getElementById('v' + target.version)?.scrollIntoView({ block: 'start' });
  }
}
onMounted(openTarget);
watch(() => route.hash, openTarget);
useHead({ title: () => t.value.name });
</script>
<template>
  <div class="updates" :lang="language">
    <header>
      <h1>{{ t.name }}</h1>
      <UpdateLanguage v-model="language" />
    </header>
    <div class="tools">
      <label
        ><Search :size="15" /><input
          v-model="search"
          type="search"
          class="text-input"
          :placeholder="t.search"
          :aria-label="t.search"
      /></label>
      <AppSelect v-model="major" :label="t.versions" :options="options" menu-align="end" />
    </div>
    <p v-if="missing" role="status">{{ t.missing }}</p>
    <p v-if="!results.length" role="status">{{ t.empty }}</p>
    <article
      v-for="note in results"
      :id="'v' + note.version"
      :key="note.version"
      :class="{ latest: note.version === latest?.version }"
    >
      <div class="meta">
        <strong>v{{ note.version }}</strong>
        <span v-if="note.version === latest?.version">{{ t.latest }}</span>
        <time :datetime="note.date">{{ note.displayDate }}</time>
        <CopyIconButton :text="base + note.version" label="link" />
      </div>
      <h2>
        <button
          type="button"
          :aria-expanded="expanded.has(note.version)"
          :aria-controls="'body-' + note.version"
          @click="toggle(note.version)"
        >
          {{ note.title }}<ChevronDown :size="16" aria-hidden="true" />
        </button>
      </h2>
      <p>{{ note.summary }}</p>
      <div v-show="expanded.has(note.version)" :id="'body-' + note.version">
        <UpdateSections v-if="expanded.has(note.version)" :sections="note.sections" />
      </div>
    </article>
  </div>
</template>
<style scoped>
.updates {
  max-width: 760px;
  margin: 0 auto 60px;
  overflow-wrap: anywhere;
}
header,
.tools,
.meta,
h2 button {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-content: space-between;
}
h1 {
  margin: 0;
  font-weight: 700;
  font-size: 24px;
  letter-spacing: -0.045em;
}
.tools {
  margin: 22px 0 30px;
}
.tools :deep(.select-control) {
  height: 34px;
  min-height: 34px;
}
label {
  flex: 1;
  position: relative;
  min-width: 0;
}
label svg {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  left: 12px;
  color: var(--muted);
}
label input {
  padding-left: 36px;
  width: 100%;
}
article {
  position: relative;
  border-left: 1px solid var(--line);
  margin-left: 6px;
  padding: 0 0 30px 26px;
  scroll-margin-top: 90px;
}
article:last-child {
  border-color: transparent;
}
article::before {
  content: '';
  position: absolute;
  left: -5px;
  top: 8px;
  width: 9px;
  height: 9px;
  background: var(--paper);
  border-radius: 50%;
  border: 2px solid var(--faint);
  box-shadow: 0 0 0 4px var(--paper);
}
article.latest::before {
  background: var(--official);
  border-color: var(--official);
}
.meta {
  color: var(--muted);
  font-size: 11px;
  flex-wrap: wrap;
  gap: 8px;
}
.meta strong {
  font-size: 12px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}
.meta span {
  font-weight: 650;
  border-radius: 6px;
  background: var(--panel);
  color: var(--success);
  padding: 3px 7px;
}
time {
  margin-left: auto;
}
h2 {
  margin: 4px 0;
  font-size: 16px;
  letter-spacing: -0.025em;
}
h2 button {
  width: 100%;
  text-align: left;
  background: none;
  border: 0;
  padding: 4px 0;
  color: var(--ink);
  font: inherit;
  letter-spacing: inherit;
  font-weight: 650;
}
h2 svg {
  flex-shrink: 0;
  color: var(--muted);
}
button[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
p {
  font-size: 13px;
  line-height: 1.55;
  color: var(--muted);
  margin: 0;
}
p[role='status'] {
  margin-bottom: 24px;
}
@media (max-width: 520px) {
  article {
    padding-left: 16px;
  }
  .tools .app-select {
    min-width: 126px;
    flex-basis: 126px;
  }
  .meta {
    gap: 5px;
  }
  time {
    font-size: 10px;
  }
}
</style>
