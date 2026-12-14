<script setup lang="ts">
import { Plus, X } from '@lucide/vue';
import { ianaTimeZones } from '~/lib/pricingWindows';
import { browserTimeZone } from '~/lib/timeZones';
import {
  AUTO_PLAN_CHOICE,
  type Provider,
  type ProviderAccount,
  type UpstreamModel,
  type WarmUp,
} from '~/lib/upstream';

const props = defineProps<{
  provider: Provider;
  accounts: ProviderAccount[];
  models: UpstreamModel[];
  planChoice?: string;
}>();
const config = defineModel<WarmUp | null>({ required: true });
const modes = [
  { label: 'On recovery', value: 'recovery' },
  { label: 'Scheduled', value: 'scheduled' },
] as const;
const zones = computed(() =>
  [...new Set([browserTimeZone(), ...ianaTimeZones()])].map((value) => ({ label: value, value })),
);
const options = computed(() =>
  props.models
    .filter((model) => {
      if (model.providerId !== props.provider.id || !model.isEnabled || model.kind !== 'chat')
        return false;
      if (props.provider.quotaReader === 'minimax-m-plan' && model.upstreamModelId === 'MiniMax-M4')
        return false;
      return props.accounts.every((account) => {
        const choice = props.planChoice ?? account.planChoice;
        const plan = choice === AUTO_PLAN_CHOICE ? account.plan : choice;
        return model.planCoverage === null || Boolean(plan && model.planCoverage.includes(plan));
      });
    })
    .map((model) => ({ value: model.id, label: model.upstreamModelId })),
);

function changeMode(mode: WarmUp['mode']) {
  if (config.value?.mode === mode) return;
  const upstreamModelId = config.value?.upstreamModelId ?? '';
  config.value =
    mode === 'recovery'
      ? { mode, upstreamModelId }
      : { mode, upstreamModelId, times: ['06:00'], timeZone: browserTimeZone() };
}
</script>
<template>
  <div class="form warm-up-fields">
    <label class="check-field"
      ><input
        type="checkbox"
        :checked="config !== null"
        @change="config ? (config = null) : changeMode('recovery')"
      />Quota Warm-up</label
    >
    <template v-if="config">
      <p class="cell-note">
        Send “ping” when the five-hour quota is full and unused. This uses plan quota.
      </p>
      <div class="field">
        <span class="field__label">Chat model</span>
        <AppSelect
          v-model="config.upstreamModelId"
          :options="options"
          label="Warm-up model"
          searchable
          placeholder="Choose one model"
          empty-text="No eligible chat models"
        />
        <span
          v-if="!options.some((option) => option.value === config?.upstreamModelId)"
          class="cell-note"
          >Select a model that counts toward the five-hour quota.</span
        >
      </div>
      <div class="warm-up-row">
        <label v-for="mode in modes" :key="mode.value" class="check-field">
          <input
            type="radio"
            name="warm-up-mode"
            :checked="config.mode === mode.value"
            @change="changeMode(mode.value)"
          />{{ mode.label }}
        </label>
      </div>
      <template v-if="config.mode === 'scheduled'">
        <div class="field">
          <span class="field__label">Time zone</span>
          <AppSelect v-model="config.timeZone" label="Time zone" searchable :options="zones" />
        </div>
        <div class="field">
          <span class="field__label">Daily schedule</span>
          <div class="warm-up-row">
            <div v-for="(_, index) in config.times" :key="index" class="warm-up-time">
              <input
                v-model="config.times[index]"
                type="time"
                class="text-input"
                :aria-label="'Daily time ' + (index + 1)"
                required
              />
              <button
                v-if="config.times.length > 1"
                type="button"
                class="text-button"
                :aria-label="'Remove time ' + (index + 1)"
                @click="config.times.splice(index, 1)"
              >
                <X :size="14" />
              </button>
            </div>
            <button type="button" class="text-button" @click="config.times.push('')">
              <Plus :size="14" />Add time
            </button>
          </div>
        </div>
      </template>
      <p v-else class="cell-note">
        Checks immediately when enabled and whenever the five-hour quota recovers.
      </p>
    </template>
  </div>
</template>
<style scoped>
.warm-up-fields {
  border-top: 1px solid var(--line);
  padding-top: 14px;
}
.warm-up-row,
.warm-up-time {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.warm-up-time {
  gap: 4px;
  flex-wrap: nowrap;
}
.warm-up-time input {
  width: auto;
}
</style>
