<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { apiErrorMessage } from '~/lib/api';
import {
  AFFINITY_IDLE_TIME_PATH,
  type AffinityIdleTimeSetting,
  formatMinutes,
} from '~/lib/settings';

interface PendingChange {
  kind: 'set' | 'reset';
  minutes: number;
}

const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const {
  data: setting,
  error: loadError,
  status,
  refresh,
} = useDashboardApi<AffinityIdleTimeSetting>(AFFINITY_IDLE_TIME_PATH, {
  key: AFFINITY_IDLE_TIME_PATH,
});

const isLoading = computed(() => status.value === 'pending' && !setting.value);

const minutesInput = ref('');
watch(
  () => setting.value?.minutes,
  (minutes) => {
    if (minutes !== undefined) minutesInput.value = String(minutes);
  },
  { immediate: true },
);

const enteredMinutes = computed(() =>
  minutesInput.value === '' ? Number.NaN : Number(minutesInput.value),
);
const isEnteredMinutesValid = computed(
  () =>
    setting.value !== undefined &&
    Number.isInteger(enteredMinutes.value) &&
    enteredMinutes.value >= setting.value.min &&
    enteredMinutes.value <= setting.value.max,
);
const isUnchanged = computed(() => enteredMinutes.value === setting.value?.minutes);

const isBusy = ref(false);
const saveError = ref('');
const pendingChange = ref<PendingChange | null>(null);
const isConfirmOpen = computed({
  get: () => pendingChange.value !== null,
  set: (isOpen) => {
    if (!isOpen) pendingChange.value = null;
  },
});

function handleSave(): void {
  if (!isEnteredMinutesValid.value || isUnchanged.value) return;
  pendingChange.value = { kind: 'set', minutes: enteredMinutes.value };
}

function handleReset(): void {
  if (!setting.value) return;
  pendingChange.value = { kind: 'reset', minutes: setting.value.defaultMinutes };
}

function applyChange(change: PendingChange): Promise<AffinityIdleTimeSetting> {
  if (change.kind === 'reset') {
    return $dashboardApi<AffinityIdleTimeSetting>(AFFINITY_IDLE_TIME_PATH, { method: 'DELETE' });
  }
  return $dashboardApi<AffinityIdleTimeSetting>(AFFINITY_IDLE_TIME_PATH, {
    method: 'PUT',
    body: { minutes: change.minutes },
  });
}

async function confirmChange(): Promise<void> {
  const change = pendingChange.value;
  if (!change) return;
  isBusy.value = true;
  saveError.value = '';
  try {
    setting.value = await applyChange(change);
    const verb = change.kind === 'reset' ? 'reset to' : 'set to';
    showToast(`Affinity idle time ${verb} ${formatMinutes(setting.value.minutes)}`);
  } catch (error) {
    saveError.value = apiErrorMessage(error, "Couldn't update the Affinity idle time.");
  } finally {
    pendingChange.value = null;
    isBusy.value = false;
  }
}
</script>

<template>
  <section class="panel settings-panel" aria-labelledby="affinity-idle-time-heading">
    <div class="panel-heading">
      <div>
        <h2 id="affinity-idle-time-heading">Affinity</h2>
        <p>How long a moved binding stays unused before it returns to its home account.</p>
      </div>
    </div>

    <AppSpinner v-if="isLoading" label="Loading setting" />
    <div v-else-if="loadError || !setting" class="settings-panel__body">
      <p class="form__error" role="alert">Couldn't load the setting.</p>
      <button class="button" type="button" @click="() => refresh()">Try again</button>
    </div>
    <form v-else class="settings-panel__form" @submit.prevent="handleSave">
      <div class="settings-panel__body">
        <label class="field">
          <span class="field__label">Affinity idle time</span>
          <NumberInput
            v-model="minutesInput"
            class="text-input settings-panel__number"
            whole
            :min="setting.min"
            :max="setting.max"
            suffix="minutes"
            required
          />
        </label>
        <p class="settings-panel__meta">
          Default {{ formatMinutes(setting.defaultMinutes) }} · allowed {{ setting.min }}–{{
            setting.max
          }}
        </p>
        <p v-if="saveError" class="form__error" role="alert">{{ saveError }}</p>
      </div>
      <div class="settings-panel__footer">
        <button
          class="button"
          type="button"
          :disabled="isBusy || setting.isDefault"
          @click="handleReset"
        >
          Reset to default
        </button>
        <button
          class="button button--primary"
          type="submit"
          :disabled="isBusy || !isEnteredMinutesValid || isUnchanged"
        >
          Save
        </button>
      </div>
    </form>

    <AppDialog
      v-if="pendingChange"
      v-model:open="isConfirmOpen"
      title="Change the Affinity idle time?"
      :description="`The new idle time of ${formatMinutes(pendingChange.minutes)} applies to each binding from its next request on. Existing bindings keep the expiry they already have.`"
    >
      <div class="dialog__actions">
        <button class="button" type="button" @click="pendingChange = null">Cancel</button>
        <button
          class="button button--primary"
          type="button"
          :disabled="isBusy"
          @click="confirmChange"
        >
          Change
        </button>
      </div>
    </AppDialog>
  </section>
</template>
