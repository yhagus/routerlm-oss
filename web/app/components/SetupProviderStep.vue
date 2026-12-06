<script setup lang="ts">
import { ArrowRight, CircleAlert, CircleCheck } from '@lucide/vue';
import { computed, ref, shallowRef } from 'vue';
import { apiErrorMessage } from '~/lib/api';
import { playgroundErrorOf, readProperty } from '~/lib/playground';
import { probePath, type ProbeResults } from '~/lib/probe';
import {
  type ConnectedProvider,
  firstCallModel,
  isConnectable,
  quickPickProviders,
} from '~/lib/setup';
import {
  acceptsApiKey,
  mainBaseUrl,
  MIN_PROVIDER_ACCOUNT_KEY_LENGTH,
  offersSignIn,
  type Provider,
  type ProviderAccount,
  type UpstreamModel,
  upstreamModelLabel,
} from '~/lib/upstream';

const props = defineProps<{
  providers: Provider[];
  upstreamModels: UpstreamModel[];
  connected: ConnectedProvider | null;
}>();
const emit = defineEmits<{
  connected: [connected: ConnectedProvider];
  next: [];
  skip: [];
}>();

const { $dashboardApi } = useNuxtApp();
const { isBlocked } = useTermsRiskAllowed();

type Check =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'testing' }
  | { status: 'passed'; latencyMs: number | null }
  | { status: 'failed'; message: string };

const connectable = computed(() =>
  props.providers.filter((provider) => isConnectable(provider) && !isBlocked(provider)),
);
const quickPicks = computed(() => quickPickProviders(connectable.value));
const otherOptions = computed(() =>
  [...connectable.value]
    .sort((first, second) => first.name.localeCompare(second.name))
    .map((provider) => ({ value: provider.id, label: provider.name })),
);

const selectedId = ref(props.connected?.provider.id ?? '');
const selected = computed(() =>
  props.connected && props.connected.provider.id === selectedId.value
    ? props.connected.provider
    : (connectable.value.find((provider) => provider.id === selectedId.value) ?? null),
);

const key = ref('');
const savedAccount = shallowRef<ProviderAccount | null>(null);
const check = ref<Check>(
  props.connected ? { status: 'passed', latencyMs: null } : { status: 'idle' },
);
const isSignInOpen = ref(false);

const isBusy = computed(() => check.value.status === 'saving' || check.value.status === 'testing');
const isPassed = computed(() => check.value.status === 'passed');
const canUseKey = computed(() => selected.value !== null && acceptsApiKey(selected.value));
const canSignIn = computed(() => selected.value !== null && offersSignIn(selected.value));
const model = computed(() =>
  selected.value ? firstCallModel(selected.value, props.upstreamModels) : null,
);
const canConnect = computed(() =>
  canUseKey.value ? key.value.length >= MIN_PROVIDER_ACCOUNT_KEY_LENGTH : canSignIn.value,
);

const heading = computed(() => {
  if (!selected.value) return 'Which provider do you use?';
  if (isPassed.value) return 'Your provider is connected';
  return canUseKey.value ? 'Paste your API key' : 'Sign in to your provider';
});
const description = computed(() => {
  if (!selected.value) return 'Pick the one you have an API key for. You can add more later.';
  if (isPassed.value) return 'The gateway can now send requests to it.';
  return canUseKey.value
    ? "It's encrypted when stored. Only its last four characters are shown."
    : 'Approve the sign-in on their page. The gateway keeps it valid.';
});

function choose(providerId: string): void {
  if (!providerId) return;
  selectedId.value = providerId;
  key.value = '';
  savedAccount.value = null;
  check.value = { status: 'idle' };
}

function changeProvider(): void {
  if (isBusy.value) return;
  selectedId.value = '';
  key.value = '';
  savedAccount.value = null;
  check.value = { status: 'idle' };
}

async function saveKey(provider: Provider): Promise<ProviderAccount> {
  const current = savedAccount.value;
  if (current) {
    return $dashboardApi<ProviderAccount>(`/provider-accounts/${current.id}`, {
      method: 'PATCH',
      body: { key: key.value },
    });
  }
  return $dashboardApi<ProviderAccount>('/provider-accounts', {
    method: 'POST',
    body: { providerId: provider.id, key: key.value, priority: 0 },
  });
}

async function connect(): Promise<void> {
  const provider = selected.value;
  if (!provider || isBusy.value || !canConnect.value) return;
  if (!canUseKey.value) {
    isSignInOpen.value = true;
    return;
  }
  check.value = { status: 'saving' };
  try {
    savedAccount.value = await saveKey(provider);
    key.value = '';
  } catch (failure) {
    check.value = {
      status: 'failed',
      message: apiErrorMessage(failure, "Couldn't save the key. Try again."),
    };
    return;
  }
  await testConnection(provider, savedAccount.value);
}

async function testConnection(provider: Provider, account: ProviderAccount): Promise<void> {
  const testModel = model.value;
  if (!testModel) {
    finish(provider, account, null);
    return;
  }
  check.value = { status: 'testing' };
  try {
    const { results } = await $dashboardApi<ProbeResults>(probePath(testModel), {
      method: 'POST',
    });
    const result = results.find((each) => each.providerAccountId === account.id);
    if (result && !result.ok) {
      check.value = {
        status: 'failed',
        message: result.errorMessage ?? `${provider.name} refused the test request.`,
      };
      return;
    }
    finish(provider, account, result?.latencyMs ?? null);
  } catch (failure) {
    const refusal = playgroundErrorOf(readProperty(failure, 'data'));
    check.value = {
      status: 'failed',
      message: refusal?.message ?? apiErrorMessage(failure, 'The test request did not finish.'),
    };
  }
}

function finish(provider: Provider, account: ProviderAccount, latencyMs: number | null): void {
  check.value = { status: 'passed', latencyMs };
  emit('connected', { provider, accountName: account.name, model: model.value });
}

async function handleSignedIn(account: ProviderAccount): Promise<void> {
  isSignInOpen.value = false;
  const provider = selected.value;
  if (!provider) return;
  savedAccount.value = account;
  await testConnection(provider, account);
}

function leave(): void {
  const provider = selected.value;
  const account = savedAccount.value;
  if (provider && account) {
    emit('connected', { provider, accountName: account.name, model: model.value });
    emit('next');
    return;
  }
  emit('skip');
}

const idleNote = computed(() => {
  if (!model.value) return 'The key is saved as it is: this provider has no chat model to test.';
  return `Connecting sends one short test request to ${upstreamModelLabel(model.value)}.`;
});
const connectLabel = computed(() => {
  if (check.value.status === 'saving') return 'Saving…';
  if (check.value.status === 'testing') return 'Testing…';
  if (check.value.status === 'failed' && savedAccount.value) return 'Try again';
  return canUseKey.value || !selected.value ? 'Connect' : 'Sign in';
});
</script>

<template>
  <form class="setup-step" @submit.prevent="isPassed ? emit('next') : connect()">
    <div class="setup-step__heading">
      <h1>{{ heading }}</h1>
      <p>{{ description }}</p>
    </div>

    <div v-if="!selected" class="setup-panel">
      <fieldset class="setup-providers">
        <legend class="sr-only">Provider</legend>
        <label v-for="provider in quickPicks" :key="provider.id" class="setup-provider">
          <input
            class="sr-only"
            type="radio"
            name="setup-provider"
            :value="provider.id"
            @change="choose(provider.id)"
          />
          <ProviderLogo
            class="provider-mark--sm"
            :logo="provider.logo"
            :name="provider.name"
            :base-url="mainBaseUrl(provider.endpoints)"
          />
          <span class="setup-provider__name">{{ provider.name }}</span>
        </label>
      </fieldset>
      <AppSelect
        class="setup-other"
        model-value=""
        :options="otherOptions"
        label="Another provider"
        :placeholder="`Another provider (${otherOptions.length} available)…`"
        searchable
        @update:model-value="choose"
      />
    </div>

    <div v-else class="setup-panel">
      <div class="setup-chosen">
        <ProviderLogo
          class="provider-mark--sm"
          :logo="selected.logo"
          :name="selected.name"
          :base-url="mainBaseUrl(selected.endpoints)"
        />
        <span class="setup-chosen__name">{{ selected.name }}</span>
        <button
          v-if="!isPassed"
          class="text-button setup-chosen__change"
          type="button"
          :disabled="isBusy"
          @click="changeProvider"
        >
          Change
        </button>
      </div>

      <div v-if="isPassed" class="setup-result">
        <CircleCheck :size="18" aria-hidden="true" />
        <div>
          <strong>{{ connected?.accountName ?? savedAccount?.name ?? 'Provider Account' }}</strong>
          <span v-if="check.status === 'passed' && check.latencyMs !== null">
            Answered the test request in
            <span class="tabular">{{ check.latencyMs }} ms</span>.
          </span>
          <span v-else>Saved and ready to serve requests.</span>
        </div>
      </div>
      <label v-else-if="canUseKey" class="field">
        <span class="field__label">API key</span>
        <input
          v-model="key"
          class="text-input text-input--masked"
          type="text"
          autocomplete="off"
          spellcheck="false"
          :placeholder="`Paste your ${selected.name} key`"
          :disabled="isBusy"
          required
        />
      </label>
      <p v-else class="setup-panel__lead">
        The sign-in opens on {{ selected.name }}'s own page in a new tab.
      </p>

      <p
        class="setup-meta"
        :class="{ 'setup-meta--bad': check.status === 'failed' }"
        aria-live="polite"
      >
        <template v-if="isPassed">
          <span>More accounts and providers can be added on Providers.</span>
        </template>
        <AppSpinner v-else-if="check.status === 'saving'" label="Saving the key…" />
        <AppSpinner
          v-else-if="check.status === 'testing'"
          :label="`Sending a test request to ${selected.name}…`"
        />
        <template v-else-if="check.status === 'failed'">
          <CircleAlert :size="13" aria-hidden="true" /><span>{{ check.message }}</span>
        </template>
        <template v-else>
          <span>{{ idleNote }}</span>
          <button
            v-if="canUseKey && canSignIn"
            class="text-button setup-meta__action"
            type="button"
            @click="isSignInOpen = true"
          >
            Sign in instead
          </button>
        </template>
      </p>
    </div>

    <div class="setup-step__actions">
      <button
        v-if="!isPassed"
        class="button button--quiet"
        type="button"
        :disabled="isBusy"
        @click="leave"
      >
        {{ savedAccount ? 'Continue anyway' : 'Skip for now' }}
      </button>
      <button v-if="isPassed" class="button button--primary setup-step__next" type="submit">
        Continue <ArrowRight :size="14" aria-hidden="true" />
      </button>
      <button
        v-else
        class="button button--primary setup-step__next"
        type="submit"
        :disabled="!selected || isBusy || !canConnect"
      >
        {{ connectLabel }} <ArrowRight :size="14" aria-hidden="true" />
      </button>
    </div>

    <ProviderAccountSignInDialog
      v-if="selected && canSignIn"
      v-model:open="isSignInOpen"
      :provider="selected"
      :account="null"
      @completed="handleSignedIn"
    />
  </form>
</template>
