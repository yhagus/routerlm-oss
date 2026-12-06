<script setup lang="ts">
import { Check } from '@lucide/vue';
import { computed } from 'vue';
import { SETUP_STEPS, type SetupStepKey } from '~/lib/setup';

const props = defineProps<{ current: SetupStepKey; skipped: SetupStepKey[] }>();

const currentIndex = computed(() => SETUP_STEPS.findIndex((step) => step.key === props.current));

const steps = computed(() =>
  SETUP_STEPS.map((step, index) => {
    const isPast = index < currentIndex.value;
    const isSkipped = isPast && props.skipped.includes(step.key);
    let state: 'done' | 'skipped' | 'current' | 'upcoming' = 'upcoming';
    if (index === currentIndex.value) state = 'current';
    else if (isSkipped) state = 'skipped';
    else if (isPast) state = 'done';
    return { ...step, number: index + 1, state };
  }),
);
</script>

<template>
  <ol class="setup-rail" aria-label="Setup steps">
    <li
      v-for="step in steps"
      :key="step.key"
      class="setup-rail__step"
      :class="`setup-rail__step--${step.state}`"
      :aria-current="step.state === 'current' ? 'step' : undefined"
    >
      <span class="setup-rail__dot" aria-hidden="true">
        <Check v-if="step.state === 'done'" :size="12" :stroke-width="2.6" />
        <template v-else>{{ step.number }}</template>
      </span>
      <span class="setup-rail__label">{{ step.label }}</span>
      <span class="sr-only">{{
        { done: '(done)', skipped: '(skipped)', current: '(current step)', upcoming: '' }[
          step.state
        ]
      }}</span>
    </li>
  </ol>
</template>
