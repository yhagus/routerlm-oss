<script setup lang="ts">
import { Timer } from '@lucide/vue';

defineProps<{ intervalOptions: { value: string; label: string }[] }>();
const isEnabled = defineModel<boolean>('enabled', { required: true });
const interval = defineModel<string>('interval', { required: true });
</script>

<template>
  <button
    class="button data-table-tool"
    :class="{ 'data-table-tool--active': isEnabled }"
    type="button"
    :aria-pressed="isEnabled"
    :title="isEnabled ? 'Auto refresh on' : 'Auto refresh off'"
    @click="isEnabled = !isEnabled"
  >
    <Timer :size="14" aria-hidden="true" />
    <span class="data-table-tool__label">Auto refresh {{ isEnabled ? 'on' : 'off' }}</span>
  </button>
  <AppSelect
    v-model="interval"
    class="auto-refresh-interval"
    :options="intervalOptions"
    label="Auto refresh interval"
    menu-align="end"
  />
</template>
