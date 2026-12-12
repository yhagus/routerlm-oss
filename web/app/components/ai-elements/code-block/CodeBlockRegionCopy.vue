<script setup lang="ts">
import { Check, Copy, X } from '@lucide/vue';
import { computed } from 'vue';
import { useCopyFeedback } from '~/composables/useCopyFeedback';

const props = defineProps<{
  text: string;
  label: string;
}>();

const { state, copy } = useCopyFeedback();

const title = computed(() => {
  if (state.value === 'copied') return 'Copied';
  if (state.value === 'failed') return "Couldn't copy";
  return `Copy ${props.label}`;
});
</script>

<template>
  <button
    class="code-block__copy"
    type="button"
    :aria-label="`Copy ${label}`"
    :title="title"
    @click="copy(text)"
  >
    <Check v-if="state === 'copied'" :size="12" aria-hidden="true" />
    <X v-else-if="state === 'failed'" :size="12" aria-hidden="true" />
    <Copy v-else :size="12" aria-hidden="true" />
    <span class="sr-only" aria-live="polite">{{ state === 'copied' ? 'Copied' : '' }}</span>
  </button>
</template>
