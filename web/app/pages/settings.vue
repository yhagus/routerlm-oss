<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { apiErrorMessage } from '~/lib/api';
import {
  ERROR_CAPTURE_RETENTION_PATH,
  type ErrorCaptureImpact,
  type ErrorCaptureRetention,
  formatDays,
  GATEWAY_USER_AGENT_PATH,
  type GatewayUserAgentSetting,
  PRIVATE_UPSTREAMS_PATH,
  type PrivateUpstreamsSetting,
  PROMPT_CAPTURE_PATH,
  type PromptCaptureSetting,
  TERMS_RISK_PROVIDERS_PATH,
  type TermsRiskProvidersSetting,
} from '~/lib/settings';

definePageMeta({ middleware: 'maintainer-only' });
useHead({ title: 'Settings' });

interface PendingShortening {
  days: number;
  deleteCount: number;
}

const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const {
  data: retention,
  error: loadError,
  status: retentionStatus,
  refresh,
} = useDashboardApi<ErrorCaptureRetention>(ERROR_CAPTURE_RETENTION_PATH, {
  key: ERROR_CAPTURE_RETENTION_PATH,
});

const isLoading = computed(() => retentionStatus.value === 'pending' && !retention.value);

const daysInput = ref('');
watch(
  () => retention.value?.days,
  (days) => {
    if (days !== undefined) daysInput.value = String(days);
  },
  { immediate: true },
);

const enteredDays = computed(() => (daysInput.value === '' ? Number.NaN : Number(daysInput.value)));
const isEnteredDaysValid = computed(
  () =>
    retention.value !== undefined &&
    Number.isInteger(enteredDays.value) &&
    enteredDays.value >= retention.value.min &&
    enteredDays.value <= retention.value.max,
);
const isUnchanged = computed(() => enteredDays.value === retention.value?.days);
const isLengthening = computed(
  () => retention.value !== undefined && enteredDays.value > retention.value.days,
);

const {
  setting: termsRisk,
  error: termsRiskLoadError,
  status: termsRiskStatus,
  refresh: refreshTermsRisk,
} = useTermsRiskAllowed();
const isTermsRiskLoading = computed(() => termsRiskStatus.value === 'pending' && !termsRisk.value);
const isTermsRiskBusy = ref(false);
const termsRiskError = ref('');
const isAllowConfirmOpen = ref(false);

async function putTermsRiskAllowed(allowed: boolean): Promise<void> {
  isTermsRiskBusy.value = true;
  termsRiskError.value = '';
  try {
    await $dashboardApi<TermsRiskProvidersSetting>(TERMS_RISK_PROVIDERS_PATH, {
      method: 'PUT',
      body: { allowed },
    });
    await refreshNuxtData(TERMS_RISK_PROVIDERS_PATH);
    showToast(allowed ? 'Terms-risk Providers allowed' : 'Terms-risk Providers blocked');
  } catch (error) {
    termsRiskError.value = apiErrorMessage(error, "Couldn't update the setting.");
  } finally {
    isTermsRiskBusy.value = false;
    isAllowConfirmOpen.value = false;
  }
}

function handleTermsRiskToggle(event: Event): void {
  if (!(event.target instanceof HTMLInputElement) || !termsRisk.value) return;
  const allowed = event.target.checked;
  event.target.checked = termsRisk.value.allowed;
  if (allowed) isAllowConfirmOpen.value = true;
  else void putTermsRiskAllowed(false);
}

const {
  data: privateUpstreams,
  error: privateUpstreamsLoadError,
  status: privateUpstreamsStatus,
  refresh: refreshPrivateUpstreams,
} = useDashboardApi<PrivateUpstreamsSetting>(PRIVATE_UPSTREAMS_PATH, {
  key: PRIVATE_UPSTREAMS_PATH,
});
const isPrivateUpstreamsLoading = computed(
  () => privateUpstreamsStatus.value === 'pending' && !privateUpstreams.value,
);
const isPrivateUpstreamsBusy = ref(false);
const privateUpstreamsError = ref('');
const isPrivateConfirmOpen = ref(false);

async function putPrivateUpstreamsAllowed(allowed: boolean): Promise<void> {
  isPrivateUpstreamsBusy.value = true;
  privateUpstreamsError.value = '';
  try {
    privateUpstreams.value = await $dashboardApi<PrivateUpstreamsSetting>(PRIVATE_UPSTREAMS_PATH, {
      method: 'PUT',
      body: { allowed },
    });
    showToast(allowed ? 'Private upstreams allowed' : 'Private upstreams blocked');
  } catch (error) {
    privateUpstreamsError.value = apiErrorMessage(error, "Couldn't update the setting.");
  } finally {
    isPrivateUpstreamsBusy.value = false;
    isPrivateConfirmOpen.value = false;
  }
}

function handlePrivateUpstreamsToggle(event: Event): void {
  if (!(event.target instanceof HTMLInputElement) || !privateUpstreams.value) return;
  const allowed = event.target.checked;
  event.target.checked = privateUpstreams.value.allowed;
  if (allowed) isPrivateConfirmOpen.value = true;
  else void putPrivateUpstreamsAllowed(false);
}

const {
  data: gatewayUserAgent,
  error: gatewayUserAgentLoadError,
  status: gatewayUserAgentStatus,
  refresh: refreshGatewayUserAgent,
} = useDashboardApi<GatewayUserAgentSetting>(GATEWAY_USER_AGENT_PATH, {
  key: GATEWAY_USER_AGENT_PATH,
});
const isGatewayUserAgentLoading = computed(
  () => gatewayUserAgentStatus.value === 'pending' && !gatewayUserAgent.value,
);
const isGatewayUserAgentBusy = ref(false);
const gatewayUserAgentError = ref('');

async function putIdentifiesGateway(identifiesGateway: boolean): Promise<void> {
  isGatewayUserAgentBusy.value = true;
  gatewayUserAgentError.value = '';
  try {
    gatewayUserAgent.value = await $dashboardApi<GatewayUserAgentSetting>(GATEWAY_USER_AGENT_PATH, {
      method: 'PUT',
      body: { identifiesGateway },
    });
    showToast(
      identifiesGateway ? 'The gateway identifies itself' : 'The gateway sends no User-Agent',
    );
  } catch (error) {
    gatewayUserAgentError.value = apiErrorMessage(error, "Couldn't update the setting.");
  } finally {
    isGatewayUserAgentBusy.value = false;
  }
}

function handleGatewayUserAgentToggle(event: Event): void {
  if (!(event.target instanceof HTMLInputElement)) return;
  void putIdentifiesGateway(event.target.checked);
}

const {
  data: promptCapture,
  error: promptCaptureLoadError,
  status: promptCaptureStatus,
  refresh: refreshPromptCapture,
} = useDashboardApi<PromptCaptureSetting>(PROMPT_CAPTURE_PATH, {
  key: PROMPT_CAPTURE_PATH,
});
const isPromptCaptureLoading = computed(
  () => promptCaptureStatus.value === 'pending' && !promptCapture.value,
);
const isPromptCaptureBusy = ref(false);
const promptCaptureError = ref('');

async function putPromptCapture(capture: boolean): Promise<void> {
  isPromptCaptureBusy.value = true;
  promptCaptureError.value = '';
  try {
    promptCapture.value = await $dashboardApi<PromptCaptureSetting>(PROMPT_CAPTURE_PATH, {
      method: 'PUT',
      body: { capture },
    });
    showToast(capture ? 'Request prompts captured' : 'Request prompts not captured');
  } catch (error) {
    promptCaptureError.value = apiErrorMessage(error, "Couldn't update the setting.");
  } finally {
    isPromptCaptureBusy.value = false;
  }
}

function handlePromptCaptureToggle(event: Event): void {
  if (!(event.target instanceof HTMLInputElement) || !promptCapture.value) return;
  const capture = event.target.checked;
  event.target.checked = promptCapture.value.capture;
  void putPromptCapture(capture);
}

const isBusy = ref(false);
const saveError = ref('');
const pendingShortening = ref<PendingShortening | null>(null);
const isConfirmOpen = computed({
  get: () => pendingShortening.value !== null,
  set: (isOpen) => {
    if (!isOpen) pendingShortening.value = null;
  },
});

async function requestChange(days: number, apply: () => Promise<void>): Promise<void> {
  if (!retention.value) return;
  isBusy.value = true;
  saveError.value = '';
  try {
    if (days < retention.value.days) {
      const { deleteCount } = await $dashboardApi<ErrorCaptureImpact>(
        `${ERROR_CAPTURE_RETENTION_PATH}/impact`,
        { query: { days } },
      );
      if (deleteCount > 0) {
        pendingShortening.value = { days, deleteCount };
        return;
      }
    }
    await apply();
  } catch (error) {
    saveError.value = apiErrorMessage(error, "Couldn't update the Retention Period.");
  } finally {
    isBusy.value = false;
  }
}

async function putDays(days: number): Promise<void> {
  retention.value = await $dashboardApi<ErrorCaptureRetention>(ERROR_CAPTURE_RETENTION_PATH, {
    method: 'PUT',
    body: { days },
  });
  showToast(`Retention Period set to ${formatDays(retention.value.days)}`);
}

async function deleteCustomDays(): Promise<void> {
  retention.value = await $dashboardApi<ErrorCaptureRetention>(ERROR_CAPTURE_RETENTION_PATH, {
    method: 'DELETE',
  });
  showToast(`Retention Period reset to ${formatDays(retention.value.days)}`);
}

function handleSave(): void {
  if (!isEnteredDaysValid.value || isUnchanged.value) return;
  const days = enteredDays.value;
  void requestChange(days, () => putDays(days));
}

function handleReset(): void {
  if (!retention.value) return;
  void requestChange(retention.value.defaultDays, deleteCustomDays);
}

async function confirmShortening(): Promise<void> {
  const shortening = pendingShortening.value;
  if (!shortening || !retention.value) return;
  isBusy.value = true;
  saveError.value = '';
  try {
    if (shortening.days === retention.value.defaultDays) await deleteCustomDays();
    else await putDays(shortening.days);
    pendingShortening.value = null;
  } catch (error) {
    saveError.value = apiErrorMessage(error, "Couldn't update the Retention Period.");
    pendingShortening.value = null;
  } finally {
    isBusy.value = false;
  }
}
</script>

<template>
  <div class="page-view">
    <PageHeading
      title="Settings"
      description="Gateway behaviour you can change without a restart."
    />

    <div class="settings-grid">
      <section class="panel settings-panel" aria-labelledby="error-captures-heading">
        <div class="panel-heading">
          <div>
            <h2 id="error-captures-heading">Error Captures</h2>
            <p>How long failed requests are kept, and what they record.</p>
          </div>
        </div>

        <AppSpinner v-if="isLoading" label="Loading settings" />
        <div v-else-if="loadError || !retention" class="settings-panel__body">
          <p class="form__error" role="alert">Couldn't load the Retention Period.</p>
          <button class="button" type="button" @click="() => refresh()">Try again</button>
        </div>
        <form v-else class="settings-panel__form" @submit.prevent="handleSave">
          <div class="settings-panel__body">
            <label class="field">
              <span class="field__label">Retention Period</span>
              <NumberInput
                v-model="daysInput"
                class="text-input settings-panel__number"
                whole
                :min="retention.min"
                :max="retention.max"
                suffix="days"
                required
              />
            </label>
            <p class="settings-panel__meta">
              Default {{ formatDays(retention.defaultDays) }} · allowed {{ retention.min }}–{{
                retention.max
              }}
            </p>
            <p v-if="saveError" class="form__error" role="alert">{{ saveError }}</p>
          </div>
          <div class="settings-panel__footer">
            <button
              class="button"
              type="button"
              :disabled="isBusy || retention.isDefault"
              @click="handleReset"
            >
              Reset to default
            </button>
            <button
              class="button button--primary"
              type="submit"
              :disabled="isBusy || !isEnteredDaysValid || isUnchanged"
            >
              Save
            </button>
          </div>
        </form>

        <AppSpinner v-if="isPromptCaptureLoading" label="Loading setting" />
        <div v-else-if="promptCaptureLoadError || !promptCapture" class="settings-panel__body">
          <p class="form__error" role="alert">Couldn't load the setting.</p>
          <button class="button" type="button" @click="() => refreshPromptCapture()">
            Try again
          </button>
        </div>
        <div v-else class="settings-panel__form settings-panel__form--divided">
          <div class="settings-panel__body">
            <p class="settings-panel__meta">
              {{ promptCapture.defaultCapture ? 'Captured' : 'Not captured' }} by default · prompts
              are the messages and text a client sends.
            </p>
            <p v-if="promptCaptureError" class="form__error" role="alert">
              {{ promptCaptureError }}
            </p>
          </div>
          <div class="settings-panel__footer settings-panel__footer--start">
            <label class="check-field">
              <input
                type="checkbox"
                role="switch"
                :checked="promptCapture.capture"
                :disabled="isPromptCaptureBusy"
                @change="handlePromptCaptureToggle"
              />
              Capture request prompts
            </label>
          </div>
        </div>
      </section>

      <ConcurrencyWaitSetting />

      <AffinityIdleTimeSetting />

      <AffinityGraceSetting />

      <ResponseCacheTtlSetting />

      <section class="panel settings-panel" aria-labelledby="terms-risk-heading">
        <div class="panel-heading">
          <div>
            <h2 id="terms-risk-heading">Terms risk</h2>
            <p>Whether Providers marked Terms risk can be used.</p>
          </div>
        </div>

        <AppSpinner v-if="isTermsRiskLoading" label="Loading setting" />
        <div v-else-if="termsRiskLoadError || !termsRisk" class="settings-panel__body">
          <p class="form__error" role="alert">Couldn't load the setting.</p>
          <button class="button" type="button" @click="() => refreshTermsRisk()">Try again</button>
        </div>
        <div v-else class="settings-panel__form">
          <div class="settings-panel__body">
            <p class="settings-panel__meta">
              {{ termsRisk.defaultAllowed ? 'Allowed' : 'Blocked' }} by default
            </p>
            <p v-if="termsRiskError" class="form__error" role="alert">{{ termsRiskError }}</p>
          </div>
          <div class="settings-panel__footer settings-panel__footer--start">
            <label class="check-field">
              <input
                type="checkbox"
                role="switch"
                :checked="termsRisk.allowed"
                :disabled="isTermsRiskBusy"
                @change="handleTermsRiskToggle"
              />
              Allow terms-risk providers
            </label>
          </div>
        </div>
      </section>

      <section class="panel settings-panel" aria-labelledby="private-upstreams-heading">
        <div class="panel-heading">
          <div>
            <h2 id="private-upstreams-heading">Private upstreams</h2>
            <p>Whether Providers can point at http URLs and private hosts.</p>
          </div>
        </div>

        <AppSpinner v-if="isPrivateUpstreamsLoading" label="Loading setting" />
        <div
          v-else-if="privateUpstreamsLoadError || !privateUpstreams"
          class="settings-panel__body"
        >
          <p class="form__error" role="alert">Couldn't load the setting.</p>
          <button class="button" type="button" @click="() => refreshPrivateUpstreams()">
            Try again
          </button>
        </div>
        <div v-else class="settings-panel__form">
          <div class="settings-panel__body">
            <p class="settings-panel__meta">
              {{ privateUpstreams.defaultAllowed ? 'Allowed' : 'Blocked' }} by default
            </p>
            <p v-if="privateUpstreamsError" class="form__error" role="alert">
              {{ privateUpstreamsError }}
            </p>
          </div>
          <div class="settings-panel__footer settings-panel__footer--start">
            <label class="check-field">
              <input
                type="checkbox"
                role="switch"
                :checked="privateUpstreams.allowed"
                :disabled="isPrivateUpstreamsBusy"
                @change="handlePrivateUpstreamsToggle"
              />
              Allow private upstreams
            </label>
          </div>
        </div>
      </section>

      <section class="panel settings-panel" aria-labelledby="gateway-user-agent-heading">
        <div class="panel-heading">
          <div>
            <h2 id="gateway-user-agent-heading">Gateway identification</h2>
            <p>Whether requests to a Provider say they came from RouterLM.</p>
          </div>
        </div>

        <AppSpinner v-if="isGatewayUserAgentLoading" label="Loading setting" />
        <div
          v-else-if="gatewayUserAgentLoadError || !gatewayUserAgent"
          class="settings-panel__body"
        >
          <p class="form__error" role="alert">Couldn't load the setting.</p>
          <button class="button" type="button" @click="() => refreshGatewayUserAgent()">
            Try again
          </button>
        </div>
        <div v-else class="settings-panel__form">
          <div class="settings-panel__body">
            <p class="settings-panel__meta">
              {{ gatewayUserAgent.defaultIdentifiesGateway ? 'Identified' : 'Anonymous' }} by
              default
            </p>
            <p v-if="gatewayUserAgentError" class="form__error" role="alert">
              {{ gatewayUserAgentError }}
            </p>
          </div>
          <div class="settings-panel__footer settings-panel__footer--start">
            <label class="check-field">
              <input
                type="checkbox"
                role="switch"
                :checked="gatewayUserAgent.identifiesGateway"
                :disabled="isGatewayUserAgentBusy"
                @change="handleGatewayUserAgentToggle"
              />
              Send a RouterLM User-Agent
            </label>
          </div>
        </div>
      </section>
    </div>

    <EmailSettings />

    <AppDialog
      v-model:open="isPrivateConfirmOpen"
      title="Allow private upstreams?"
      description="The gateway will send Provider Account keys to http URLs and to hosts on your network. Anyone who signs in to the dashboard can then reach those hosts through a Provider."
    >
      <div class="dialog__actions">
        <button class="button" type="button" @click="isPrivateConfirmOpen = false">Cancel</button>
        <button
          class="button button--danger"
          type="button"
          :disabled="isPrivateUpstreamsBusy"
          @click="putPrivateUpstreamsAllowed(true)"
        >
          Allow
        </button>
      </div>
    </AppDialog>

    <AppDialog
      v-model:open="isAllowConfirmOpen"
      title="Allow terms-risk providers?"
      description="These Providers sign in as the provider's own app, which may breach its terms of use and can put the accounts behind them at risk."
    >
      <div class="dialog__actions">
        <button class="button" type="button" @click="isAllowConfirmOpen = false">Cancel</button>
        <button
          class="button button--danger"
          type="button"
          :disabled="isTermsRiskBusy"
          @click="putTermsRiskAllowed(true)"
        >
          Allow
        </button>
      </div>
    </AppDialog>

    <AppDialog
      v-if="pendingShortening"
      v-model:open="isConfirmOpen"
      title="Delete older Error Captures?"
      :description="`${pendingShortening.deleteCount} Error Captures older than ${formatDays(pendingShortening.days)} will be permanently deleted at the next hourly run. This can't be undone.`"
    >
      <div class="dialog__actions">
        <button class="button" type="button" @click="pendingShortening = null">Cancel</button>
        <button
          class="button button--danger"
          type="button"
          :disabled="isBusy"
          @click="confirmShortening"
        >
          Shorten and delete
        </button>
      </div>
    </AppDialog>
  </div>
</template>
