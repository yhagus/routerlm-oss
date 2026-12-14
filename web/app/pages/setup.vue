<script setup lang="ts">
import { companyBody } from '~/lib/companyBody';
import { nextTick, onMounted, ref, shallowRef, watch } from 'vue';
import type { Credentials } from '~/components/CredentialsForm.vue';
import { apiErrorMessage } from '~/lib/api';
import type { ApiKeySummary, CreatedApiKey } from '~/lib/api-keys';
import { type ConnectedProvider, firstCallModel, resumeStep, type SetupStepKey } from '~/lib/setup';
import type { Provider, ProviderAccount, UpstreamModel } from '~/lib/upstream';
import type { User, Brand } from '~/lib/users';

definePageMeta({ layout: 'auth', wideAuthCard: true });
useHead({ title: 'Set up RouterLM' });

const currentUser = useCurrentUser();
const { $dashboardApi } = useNuxtApp();

const step = ref<SetupStepKey | null>(currentUser.value ? null : 'account');
const skipped = ref<SetupStepKey[]>([]);
const isSubmitting = ref(false);
const errorMessage = ref('');
const loadError = ref('');

const providers = shallowRef<Provider[]>([]);
const upstreamModels = shallowRef<UpstreamModel[]>([]);
const connected = shallowRef<ConnectedProvider | null>(null);
const hasApiKey = ref(false);
const createdKey = shallowRef<CreatedApiKey | null>(null);
const stepElement = ref<HTMLElement | null>(null);

async function loadProgress(): Promise<void> {
  loadError.value = '';
  try {
    const [loadedProviders, loadedModels, accounts, apiKeys] = await Promise.all([
      $dashboardApi<Provider[]>('/providers'),
      $dashboardApi<UpstreamModel[]>('/upstream-models'),
      $dashboardApi<ProviderAccount[]>('/provider-accounts'),
      $dashboardApi<ApiKeySummary[]>('/api-keys'),
    ]);
    providers.value = loadedProviders;
    upstreamModels.value = loadedModels;
    hasApiKey.value = apiKeys.some((apiKey) => apiKey.revokedAt === null);
    const account = accounts.find((each) => each.isEnabled) ?? accounts[0];
    const provider = loadedProviders.find((each) => each.id === account?.providerId);
    connected.value =
      account && provider
        ? { provider, accountName: account.name, model: firstCallModel(provider, loadedModels) }
        : null;
  } catch (error) {
    loadError.value = apiErrorMessage(error, "Couldn't load what's set up so far.");
  }
}

async function resume(): Promise<void> {
  await loadProgress();
  step.value = resumeStep({ connected: connected.value, hasApiKey: hasApiKey.value });
}

onMounted(() => {
  if (step.value === null) void resume();
});

async function createFirstUser(credentials: Credentials & Brand): Promise<void> {
  isSubmitting.value = true;
  errorMessage.value = '';
  try {
    currentUser.value = await $dashboardApi<User>('/auth/setup', {
      method: 'POST',
      body: companyBody(credentials),
    });
    await resume();
  } catch (error) {
    errorMessage.value = apiErrorMessage(error, "Couldn't create your account. Try again.");
  } finally {
    isSubmitting.value = false;
  }
}

function goTo(next: SetupStepKey, skipping?: SetupStepKey): void {
  if (skipping && !skipped.value.includes(skipping)) skipped.value.push(skipping);
  if (!skipping) skipped.value = skipped.value.filter((key) => key !== step.value);
  step.value = next;
}

function handleConnected(next: ConnectedProvider): void {
  connected.value = next;
}

function handleKeyCreated(apiKey: CreatedApiKey): void {
  createdKey.value = apiKey;
  hasApiKey.value = true;
}

async function finish(): Promise<void> {
  await navigateTo('/');
}

watch(step, async (_, previous) => {
  if (previous === null || previous === undefined) return;
  await nextTick();
  const heading = stepElement.value?.querySelector<HTMLElement>('h1');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
});
</script>

<template>
  <div class="page-view setup">
    <SetupStepRail v-if="step" :current="step" :skipped="skipped" />

    <div ref="stepElement" class="setup__stage">
      <div v-if="step === null" class="setup-step setup-step--loading">
        <p v-if="loadError" class="form__error" role="alert">{{ loadError }}</p>
        <button v-if="loadError" class="button" type="button" @click="resume">Try again</button>
        <AppSpinner v-else label="Checking what's set up…" />
      </div>
      <Transition v-else name="setup-step" mode="out-in">
        <SetupAccountStep
          v-if="step === 'account'"
          key="account"
          :is-submitting="isSubmitting"
          :error-message="errorMessage"
          @submit="createFirstUser"
        />
        <SetupProviderStep
          v-else-if="step === 'provider'"
          key="provider"
          :providers="providers"
          :upstream-models="upstreamModels"
          :connected="connected"
          @connected="handleConnected"
          @next="goTo('api-key')"
          @skip="goTo('api-key', 'provider')"
        />
        <SetupApiKeyStep
          v-else-if="step === 'api-key'"
          key="api-key"
          :created-key="createdKey"
          :has-api-key="hasApiKey"
          @created="handleKeyCreated"
          @next="goTo('first-call')"
          @skip="goTo('first-call', 'api-key')"
        />
        <SetupFirstCallStep
          v-else
          key="first-call"
          :connected="connected"
          :created-key="createdKey"
          @finish="finish"
        />
      </Transition>
    </div>
  </div>
</template>
