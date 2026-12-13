import { useDocumentVisibility, useIntervalFn } from '@vueuse/core';
import { computed, watch, type Ref } from 'vue';

export function usePollWhileVisible(
  poll: () => unknown,
  intervalMs: number,
  enabled?: Ref<boolean>,
): void {
  const visibility = useDocumentVisibility();
  const shouldPoll = computed(() => visibility.value === 'visible' && (enabled?.value ?? true));
  const { pause, resume } = useIntervalFn(poll, intervalMs, {
    immediate: shouldPoll.value,
  });

  watch(shouldPoll, (active) => {
    if (!active) {
      pause();
      return;
    }
    poll();
    resume();
  });
}
