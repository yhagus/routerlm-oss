<script setup lang="ts">
import type { NoteSection } from '~/lib/releaseNotes';
defineProps<{ sections: NoteSection[] }>();
</script>
<template>
  <section
    v-for="section in sections"
    :key="section.heading"
    class="update-section"
    :class="{ 'needs-action': section.action }"
  >
    <h3>{{ section.heading }}</h3>
    <ul>
      <li v-for="item in section.items" :key="item">{{ item }}</li>
    </ul>
    <img
      v-for="image in section.images"
      :key="image.src"
      :src="image.src"
      :alt="image.alt"
      loading="lazy"
    />
  </section>
</template>
<style scoped>
.update-section {
  margin-top: 18px;
  color: var(--ink-2);
  font-size: 13px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
h3 {
  font-weight: 700;
  font-size: 13px;
  color: var(--ink);
  margin: 0 0 5px;
}
ul {
  margin: 0;
  padding-left: 18px;
  list-style: disc;
}
li + li {
  margin-top: 5px;
}
li::marker {
  color: var(--muted);
}
.needs-action {
  padding: 12px 16px;
  background: var(--warning-surface);
  border-left: 3px solid var(--amber);
  border-radius: 4px 10px 10px 4px;
}
.needs-action h3 {
  color: var(--warning-ink);
}
img {
  margin-top: 12px;
  border-radius: 10px;
  max-width: 100%;
}
</style>
