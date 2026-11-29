<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { apiErrorMessage } from '~/lib/api';
import {
  formatCacheLifetime,
  hoursOf,
  RESPONSE_CACHE_TTL_PATH,
  type ResponseCacheTtlSetting,
  SECONDS_PER_HOUR,
} from '~/lib/settings';

interface PendingChange {
  kind: 'set' | 'reset';
  seconds: number;
}

const HOURS_INPUT_DECIMALS = 4;

const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const {
  data: setting,
  error: loadError,
  status,
  refresh,
} = useDashboardApi<ResponseCacheTtlSetting>(RESPONSE_CACHE_TTL_PATH, {
  key: RESPONSE_CACHE_TTL_PATH,
});

const isLoading = computed(() => status.value === 'pending' && !setting.value);

function hoursText(seconds: number): string {
  return String(Number(hoursOf(seconds).toFixed(HOURS_INPUT_DECIMALS)));
}

const hoursInput = ref('');
watch(
  () => setting.value?.seconds,
  (seconds) => {
    if (seconds !== undefined) hoursInput.value = hoursText(seconds);
  },
  { immediate: true },
);

const enteredSeconds = computed(() =>
  hoursInput.value === '' ? Number.NaN : Math.round(Number(hoursInput.value) * SECONDS_PER_HOUR),
);
const isEnteredSecondsValid = computed(
  () =>
    setting.value !== undefined &&
    Number.isInteger(enteredSeconds.value) &&
    enteredSeconds.value >= setting.value.min &&
    enteredSeconds.value <= setting.value.max,
);
const isUnchanged = computed(() => enteredSeconds.value === setting.value?.seconds);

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
  if (!isEnteredSecondsValid.value || isUnchanged.value) return;
  pendingChange.value = { kind: 'set', seconds: enteredSeconds.value };
}

function handleReset(): void {
  if (!setting.value) return;
  pendingChange.value = { kind: 'reset', seconds: setting.value.defaultSeconds };
}

function applyChange(change: PendingChange): Promise<ResponseCacheTtlSetting> {
  if (change.kind === 'reset') {
    return $dashboardApi<ResponseCacheTtlSetting>(RESPONSE_CACHE_TTL_PATH, { method: 'DELETE' });
  }
  return $dashboardApi<ResponseCacheTtlSetting>(RESPONSE_CACHE_TTL_PATH, {
    method: 'PUT',
    body: { seconds: change.seconds },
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
    showToast(`Response Cache lifetime ${verb} ${formatCacheLifetime(setting.value.seconds)}`);
  } catch (error) {
    saveError.value = apiErrorMessage(error, "Couldn't update the Response Cache lifetime.");
  } finally {
    pendingChange.value = null;
    isBusy.value = false;
  }
}
</script>

<template>
  <section class="panel settings-panel" aria-labelledby="response-cache-ttl-heading">
    <div class="panel-heading">
      <div>
        <h2 id="response-cache-ttl-heading">Response Cache</h2>
        <p>How long a cached answer is kept. Applies to new entries.</p>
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
          <span class="field__label">Response Cache lifetime</span>
          <NumberInput
            v-model="hoursInput"
            class="text-input settings-panel__number"
            :min="hoursOf(setting.min)"
            :max="hoursOf(setting.max)"
            suffix="hours"
            required
          />
        </label>
        <p class="settings-panel__meta">
          Default {{ formatCacheLifetime(setting.defaultSeconds) }} · allowed
          {{ formatCacheLifetime(setting.min) }}–{{ formatCacheLifetime(setting.max) }}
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
          :disabled="isBusy || !isEnteredSecondsValid || isUnchanged"
        >
          Save
        </button>
      </div>
    </form>

    <AppDialog
      v-if="pendingChange"
      v-model:open="isConfirmOpen"
      title="Change the Response Cache lifetime?"
      :description="`Answers cached from now on are kept for ${formatCacheLifetime(pendingChange.seconds)}. Answers already cached keep the lifetime they have.`"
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
