<script setup lang="ts">
import { ArrowRight, Check, Copy, MessageSquareText } from '@lucide/vue';
import { computed, ref } from 'vue';
import { copyShortcut, useCopyFeedback } from '~/composables/useCopyFeedback';
import { DOCS_PLACEHOLDER_URL, useGatewayUrl } from '~/composables/useGatewayUrl';
import type { CreatedApiKey } from '~/lib/api-keys';
import { API_KEY_PLACEHOLDER, type ConnectedProvider, firstCallCurl } from '~/lib/setup';

const props = defineProps<{
  connected: ConnectedProvider | null;
  createdKey: CreatedApiKey | null;
}>();
const emit = defineEmits<{ finish: [] }>();

const { withGatewayUrl } = useGatewayUrl();
const { state: copyState, copy } = useCopyFeedback();
const codeElement = ref<HTMLElement | null>(null);

const gatewayUrl = withGatewayUrl(DOCS_PLACEHOLDER_URL);

const modelName = computed(() => {
  const connected = props.connected;
  if (!connected?.model) return 'my-model';
  return `upstream/${connected.provider.slug}/${connected.model.upstreamModelId}`;
});

const curl = computed(() =>
  firstCallCurl({ gatewayUrl, apiKey: props.createdKey, modelName: modelName.value }),
);

const caption = computed(() => {
  if (!props.connected?.model) return 'Connect a provider, then set "model" to one of its models.';
  if (!props.createdKey) return `Replace ${API_KEY_PLACEHOLDER} with one of your API keys.`;
  return `Asks ${props.connected.provider.name} for a one-sentence greeting.`;
});

const copyLabel = computed(() => {
  if (copyState.value === 'copied') return 'Copied';
  if (copyState.value === 'manual') return `Press ${copyShortcut()}`;
  if (copyState.value === 'failed') return "Couldn't copy";
  return 'Copy';
});
</script>

<template>
  <div class="setup-step">
    <div class="setup-step__heading">
      <h1>Send your first request</h1>
      <p>Run this in a terminal. A reply means your app can use RouterLM.</p>
    </div>

    <figure class="setup-panel setup-panel--code">
      <div class="setup-code__bar">
        <span>Terminal</span>
        <button class="button setup-code__copy" type="button" @click="copy(curl, codeElement)">
          <Check v-if="copyState === 'copied'" :size="13" aria-hidden="true" />
          <Copy v-else :size="13" aria-hidden="true" />
          <span aria-live="polite">{{ copyLabel }}</span>
        </button>
      </div>
      <pre class="setup-code__body"><code ref="codeElement">{{ curl }}</code></pre>
      <figcaption class="setup-code__caption">{{ caption }}</figcaption>
    </figure>

    <div class="setup-step__actions">
      <NuxtLink class="button button--quiet" to="/playground">
        <MessageSquareText :size="14" aria-hidden="true" /> Try the Playground
      </NuxtLink>
      <button class="button button--primary setup-step__next" type="button" @click="emit('finish')">
        Go to Overview <ArrowRight :size="14" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
