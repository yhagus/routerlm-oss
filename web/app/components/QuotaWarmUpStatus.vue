<script setup lang="ts">
import { apiErrorMessage } from '~/lib/api';
import type { ProviderAccount, WarmUpState } from '~/lib/upstream';

const props = defineProps<{
  account: ProviderAccount;
  now: number;
  refresh: () => Promise<unknown>;
}>();
const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const sending = ref(false);
const state = computed(() => props.account.warmUpState);
const format = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const next = computed(() => {
  const config = props.account.warmUp;
  if (!config) return '';
  if (state.value.retryAt && state.value.retryAt > props.now)
    return 'Retry after ' + format.format(state.value.retryAt);
  if (config.mode === 'recovery') {
    const reset = state.value.resetAt;
    return reset && reset > props.now
      ? 'Next reset ' + format.format(reset)
      : 'Waiting for quota reading';
  }
  const local = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: config.timeZone,
  }).format(props.now);
  const time = config.times.find((t) => t > local);
  return 'Next check ' + (time ?? 'tomorrow ' + config.times[0]) + ' · ' + config.timeZone;
});
async function run() {
  sending.value = true;
  try {
    const outcome = await $dashboardApi<WarmUpState | null>(
      '/provider-accounts/' + props.account.id + '/warm-up',
      { method: 'POST' },
    );
    showToast(outcome?.reason ?? 'Warm-up unavailable or already running');
    await props.refresh();
  } catch (error) {
    showToast(apiErrorMessage(error, "Couldn't run warm-up."));
  } finally {
    sending.value = false;
  }
}
</script>
<template>
  <div v-if="account.warmUp" class="warm-up-status">
    <strong
      >Warm-up · {{ account.warmUp.mode === 'scheduled' ? 'Scheduled' : 'On recovery' }}</strong
    >
    <span v-if="state.lastSuccessAt" class="cell-note"
      >Last success {{ format.format(state.lastSuccessAt) }}</span
    >
    <span class="cell-note">{{ next }}</span>
    <span
      v-if="state.checkedAt && state.status !== 'success'"
      class="cell-note"
      :title="format.format(state.checkedAt)"
      >{{ state.status === 'failed' ? 'Failed' : 'Skipped' }} · {{ state.reason }}</span
    >
    <button
      class="text-button"
      type="button"
      :disabled="sending || !account.isEnabled"
      @click="run"
    >
      {{ sending ? 'Checking…' : 'Warm up now' }}
    </button>
  </div>
</template>
<style scoped>
.warm-up-status {
  margin-top: 8px;
  white-space: normal;
  min-width: 155px;
  font-size: 11px;
}
.warm-up-status button {
  margin-top: 4px;
}
</style>
