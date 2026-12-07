<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ href?: string; target?: string }>();

const { routePathOf } = useDocsLocale();
const to = computed(() => routePathOf(props.href ?? ''));
</script>

<template>
  <NuxtLink :href="to" :target="target"><slot /></NuxtLink>
</template>
