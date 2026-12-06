<script setup lang="ts">
import { ArrowRight, Check, CircleAlert, Copy, KeyRound } from '@lucide/vue';
import { computed, ref } from 'vue';
import { copyShortcut, useCopyFeedback } from '~/composables/useCopyFeedback';
import { apiErrorMessage } from '~/lib/api';
import type { CreatedApiKey } from '~/lib/api-keys';
import { FIRST_API_KEY_NAME } from '~/lib/setup';

const props = defineProps<{ createdKey: CreatedApiKey | null; hasApiKey: boolean }>();
const emit = defineEmits<{ created: [apiKey: CreatedApiKey]; next: []; skip: [] }>();

const { $dashboardApi } = useNuxtApp();
const { state: copyState, copy } = useCopyFeedback();

const name = ref(FIRST_API_KEY_NAME);
const isSaving = ref(false);
const errorMessage = ref('');
const keyElement = ref<HTMLElement | null>(null);

const hasExistingKey = computed(() => props.hasApiKey && !props.createdKey);
const isReady = computed(() => props.createdKey !== null || hasExistingKey.value);
const heading = computed(() => {
  if (props.createdKey) return 'Copy your API key';
  if (hasExistingKey.value) return 'You already have an API key';
  return 'Create a key for your app';
});
const description = computed(() => {
  if (props.createdKey) {
    return props.createdKey.isCopyable
      ? 'Your app sends it with every request. You can copy it again later.'
      : "Copy it now: it won't be shown again.";
  }
  if (hasExistingKey.value) return 'Use it in the next step, or create more on API Keys.';
  return 'Your app sends this key with every request to the gateway.';
});

async function submit(): Promise<void> {
  if (isReady.value) {
    emit('next');
    return;
  }
  if (isSaving.value) return;
  isSaving.value = true;
  errorMessage.value = '';
  try {
    const created = await $dashboardApi<CreatedApiKey>('/api-keys', {
      method: 'POST',
      body: {
        name: name.value.trim() || FIRST_API_KEY_NAME,
        expiresAt: null,
        allowedModelIds: [],
        allowedModelGroupIds: [],
        directUpstreamAccess: true,
        responseCache: false,
        spendLimit: null,
        requestRate: null,
        concurrencyLimit: null,
      },
    });
    emit('created', created);
  } catch (failure) {
    errorMessage.value = apiErrorMessage(failure, "Couldn't create the API Key. Try again.");
  } finally {
    isSaving.value = false;
  }
}

const copyLabel = computed(() => {
  if (copyState.value === 'copied') return 'Copied';
  if (copyState.value === 'manual') return `Press ${copyShortcut()}`;
  if (copyState.value === 'failed') return "Couldn't copy";
  return 'Copy';
});
</script>

<template>
  <form class="setup-step" @submit.prevent="submit">
    <div class="setup-step__heading">
      <h1>{{ heading }}</h1>
      <p>{{ description }}</p>
    </div>

    <div class="setup-panel">
      <div v-if="createdKey" class="field">
        <span class="field__label">{{ createdKey.name }}</span>
        <div class="setup-secret">
          <KeyRound class="setup-secret__icon" :size="14" aria-hidden="true" />
          <code ref="keyElement" class="setup-secret__value">{{ createdKey.key }}</code>
          <button
            class="button setup-secret__copy"
            type="button"
            @click="copy(createdKey.key, keyElement)"
          >
            <Check v-if="copyState === 'copied'" :size="13" aria-hidden="true" />
            <Copy v-else :size="13" aria-hidden="true" />
            <span aria-live="polite">{{ copyLabel }}</span>
          </button>
        </div>
      </div>
      <div v-else-if="hasExistingKey" class="setup-result">
        <KeyRound :size="18" aria-hidden="true" />
        <div>
          <strong>An API Key is ready</strong>
          <span>Keys are listed, rotated and revoked on API Keys.</span>
        </div>
      </div>
      <label v-else class="field">
        <span class="field__label">Key name</span>
        <input
          v-model="name"
          class="text-input"
          type="text"
          autocomplete="off"
          maxlength="120"
          :disabled="isSaving"
        />
      </label>

      <dl class="setup-facts">
        <div>
          <dt>Models</dt>
          <dd>Every Model, and provider models directly</dd>
        </div>
        <div>
          <dt>Limits</dt>
          <dd>None yet. Add spend and rate limits on API Keys.</dd>
        </div>
        <div>
          <dt>Expires</dt>
          <dd>Never, until you revoke or rotate it</dd>
        </div>
        <div>
          <dt>Cache</dt>
          <dd>Off. Turn on response caching on API Keys.</dd>
        </div>
      </dl>
    </div>

    <div class="setup-step__actions">
      <p v-if="errorMessage" class="setup-meta setup-meta--bad" role="alert">
        <CircleAlert :size="13" aria-hidden="true" /><span>{{ errorMessage }}</span>
      </p>
      <button
        v-else-if="!isReady"
        class="button button--quiet"
        type="button"
        :disabled="isSaving"
        @click="emit('skip')"
      >
        Skip for now
      </button>
      <button class="button button--primary setup-step__next" type="submit" :disabled="isSaving">
        <template v-if="isReady">Continue</template>
        <template v-else>{{ isSaving ? 'Creating…' : 'Create API key' }}</template>
        <ArrowRight :size="14" aria-hidden="true" />
      </button>
    </div>
  </form>
</template>
