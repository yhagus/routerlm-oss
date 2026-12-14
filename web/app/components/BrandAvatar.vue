<script setup lang="ts">
import type { Brand } from '~/lib/users';
const props = defineProps<{ brand: Brand }>();
const initials = computed(
  () =>
    props.brand.brandName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word.charAt(0))
      .join('')
      .toUpperCase() || 'R',
);
</script>

<template>
  <span class="brand-avatar" aria-hidden="true">
    <img v-if="brand.brandLogo" :src="brand.brandLogo" alt="" />
    <template v-else>{{ initials }}</template>
  </span>
</template>

<style scoped>
.brand-avatar {
  display: inline-grid;
  place-items: center;
  width: var(--avatar-size, 30px);
  height: var(--avatar-size, 30px);
  flex: none;
  border-radius: 9px;
  background: var(--chip);
  border: 1px solid var(--line);
  overflow: hidden;
  color: var(--ink-2);
  font-size: 11px;
  font-weight: 650;
}
img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
</style>
