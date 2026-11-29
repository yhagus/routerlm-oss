<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { apiErrorMessage } from '~/lib/api';
import { AFFINITY_GRACE_PATH, type AffinityGraceSetting, formatSeconds } from '~/lib/settings';

interface PendingChange {
  kind: 'set' | 'reset';
  seconds: number;
}

const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const {
  data: setting,
  error: loadError,
  status,
  refresh,
} = useDashboardApi<AffinityGraceSetting>(AFFINITY_GRACE_PATH, {
  key: AFFINITY_GRACE_PATH,
});

const isLoading = computed(() => status.value === 'pending' && !setting.value);

const secondsInput = ref('');
watch(
  () => setting.value?.seconds,
  (seconds) => {
    if (seconds !== undefined) secondsInput.value = String(seconds);
  },
  { immediate: true },
);

const enteredSeconds = computed(() =>
  secondsInput.value === '' ? Number.NaN : Number(secondsInput.value),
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

function applyChange(change: PendingChange): Promise<AffinityGraceSetting> {
  if (change.kind === 'reset') {
    return $dashboardApi<AffinityGraceSetting>(AFFINITY_GRACE_PATH, { method: 'DELETE' });
  }
  return $dashboardApi<AffinityGraceSetting>(AFFINITY_GRACE_PATH, {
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
    showToast(`Affinity grace ${verb} ${formatSeconds(setting.value.seconds)}`);
  } catch (error) {
    saveError.value = apiErrorMessage(error, "Couldn't update the Affinity grace.");
  } finally {
    pendingChange.value = null;
    isBusy.value = false;
  }
}
</script>

<template>
  <section class="panel settings-panel" aria-labelledby="affinity-grace-heading">
    <div class="panel-heading">
      <div>
        <h2 id="affinity-grace-heading">Affinity grace</h2>
        <p>
          How long a request waits for its Conversation's own Provider Account when that account is
          full, before using another account and paying a cold cache. 0 uses another account at
          once.
        </p>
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
          <span class="field__label">Affinity grace</span>
          <NumberInput
            v-model="secondsInput"
            class="text-input settings-panel__number"
            whole
            :min="setting.min"
            :max="setting.max"
            suffix="seconds"
            required
          />
        </label>
        <p class="settings-panel__meta">
          Default {{ formatSeconds(setting.defaultSeconds) }} · allowed {{ setting.min }}–{{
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
          :disabled="isBusy || !isEnteredSecondsValid || isUnchanged"
        >
          Save
        </button>
      </div>
    </form>

    <AppDialog
      v-if="pendingChange"
      v-model:open="isConfirmOpen"
      title="Change the Affinity grace?"
      :description="`The new Affinity grace of ${formatSeconds(pendingChange.seconds)} applies to requests from now on.`"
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
