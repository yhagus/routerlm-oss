<script setup lang="ts">
import { ChevronRight } from '@lucide/vue';
import {
  quotaMeterCount,
  quotaMeterExpiredAt,
  quotaMeterFill,
  quotaMeterRemaining,
  quotaMeterTone,
  resetCountdown,
} from '~/lib/quotaMeters';
import type { QuotaMeter } from '~/lib/upstream';

const props = defineProps<{
  meter: QuotaMeter;
  now: number;
  actionLabel?: string;
  isExpired?: boolean;
}>();
const emit = defineEmits<{ activate: [] }>();

const isAction = computed(() => props.actionLabel !== undefined);
const remaining = computed(() => quotaMeterRemaining(props.meter));
const count = computed(() => quotaMeterCount(props.meter));
const measured = computed(() =>
  count.value === null ? remaining.value : `${count.value} credits`,
);
const countdown = computed(() => resetCountdown(props.meter.resetsAt, props.now));
const summary = computed(() => {
  if (props.isExpired) {
    return [count.value, quotaMeterExpiredAt(props.meter)].filter(Boolean).join(' · ');
  }
  return countdown.value ? `${measured.value} · ${countdown.value}` : measured.value;
});
const tone = computed(() => (props.isExpired ? 'muted' : quotaMeterTone(props.meter)));
const accessibleName = computed(
  () => `${props.actionLabel}. ${props.meter.label}: ${summary.value}`,
);
</script>

<template>
  <component
    :is="isAction ? 'button' : 'div'"
    :type="isAction ? 'button' : undefined"
    class="quota-meter"
    :class="{ 'quota-meter--action': isAction }"
    :aria-label="isAction ? accessibleName : undefined"
    @click="isAction && emit('activate')"
  >
    <span class="quota-meter__caption">
      <span class="quota-meter__label">
        {{ meter.label }}
        <ChevronRight v-if="isAction" class="quota-meter__chevron" :size="12" aria-hidden="true" />
      </span>
      <span class="quota-meter__summary tabular">{{ summary }}</span>
    </span>
    <span
      class="quota-meter__track"
      :role="isAction ? undefined : 'meter'"
      :aria-hidden="isAction ? 'true' : undefined"
      :aria-label="isAction ? undefined : `${meter.label} remaining`"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="quotaMeterFill(meter)"
      :aria-valuetext="summary"
    >
      <span
        class="quota-meter__fill"
        :class="`quota-meter__fill--${tone}`"
        :style="{ width: `${quotaMeterFill(meter)}%` }"
      />
    </span>
  </component>
</template>
