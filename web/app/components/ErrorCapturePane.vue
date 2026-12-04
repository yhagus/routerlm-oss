<script setup lang="ts">
import { Check, Copy, EyeOff, Scissors } from '@lucide/vue';
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui';
import { computed, ref, useTemplateRef } from 'vue';
import { copyShortcut, useCopyFeedback } from '~/composables/useCopyFeedback';
import {
  capturedBodyOf,
  formatBytes,
  promptsWereRedacted,
  readableBody,
} from '~/lib/errorCaptures';

const props = defineProps<{
  title: string;
  description: string;
  headers: Record<string, string>;
  body: string;
}>();

type Tab = 'body' | 'headers';
type View = 'formatted' | 'raw';

const tab = ref<Tab>('body');
const bodyView = ref<View>('formatted');
const headersView = ref<View>('formatted');
const { state, copy } = useCopyFeedback();
const bodyElement = useTemplateRef<HTMLElement>('bodyElement');
const headersElement = useTemplateRef<HTMLElement>('headersElement');

const view = computed<View>({
  get: () => (tab.value === 'body' ? bodyView.value : headersView.value),
  set: (next) => {
    if (tab.value === 'body') bodyView.value = next;
    else headersView.value = next;
  },
});

const headerEntries = computed(() => Object.entries(props.headers));
const capturedBody = computed(() => capturedBodyOf(props.body));
const formattedBody = computed(() => readableBody(capturedBody.value.text));
const shownBodyText = computed(() =>
  bodyView.value === 'raw' ? capturedBody.value.text : formattedBody.value,
);
const isPromptsRedacted = computed(() => promptsWereRedacted(capturedBody.value.text));
const bodySizeLabel = computed(() => formatBytes(capturedBody.value.sizeBytes));
const headersText = computed(() =>
  headerEntries.value.map(([name, value]) => `${name}: ${value}`).join('\n'),
);
const isShownEmpty = computed(() =>
  tab.value === 'body' ? props.body.trim() === '' : headerEntries.value.length === 0,
);
const copyLabel = computed(() => (tab.value === 'body' ? 'Copy body' : 'Copy headers'));
const copyText = computed(() => {
  if (state.value === 'copied') return 'Copied';
  if (state.value === 'failed') return "Couldn't copy";
  if (state.value === 'manual') return `Press ${copyShortcut()}`;
  return 'Copy';
});

function copyShown(): void {
  const isBody = tab.value === 'body';
  void copy(
    isBody ? shownBodyText.value : headersText.value,
    isBody ? bodyElement.value : headersElement.value,
  );
}
</script>

<template>
  <section class="panel capture-pane">
    <TabsRoot v-model="tab" class="capture-pane__tabs">
      <header class="capture-pane__head">
        <div class="capture-pane__title">
          <h2>{{ title }}</h2>
          <p>{{ description }}</p>
        </div>
        <div class="capture-pane__tools">
          <TabsList class="segmented" :aria-label="`${title} view`">
            <TabsTrigger class="segmented__option" value="body">
              Body
              <span v-if="capturedBody.text.trim() !== ''" class="capture-pane__count tabular">{{
                bodySizeLabel
              }}</span>
            </TabsTrigger>
            <TabsTrigger class="segmented__option" value="headers">
              Headers <span class="capture-pane__count tabular">{{ headerEntries.length }}</span>
            </TabsTrigger>
          </TabsList>
          <div class="segmented" role="group" :aria-label="`${title} format`">
            <button
              class="segmented__option capture-pane__view"
              type="button"
              :aria-pressed="view === 'raw'"
              @click="view = 'raw'"
            >
              Raw
            </button>
            <button
              class="segmented__option capture-pane__view"
              type="button"
              :aria-pressed="view === 'formatted'"
              @click="view = 'formatted'"
            >
              Formatted
            </button>
          </div>
          <button
            class="capture-pane__copy"
            type="button"
            :aria-label="copyLabel"
            :disabled="isShownEmpty"
            @click="copyShown"
          >
            <Check v-if="state === 'copied'" :size="13" aria-hidden="true" />
            <Copy v-else :size="13" aria-hidden="true" />
            <span aria-hidden="true">{{ copyText }}</span>
            <span class="sr-only" aria-live="polite">{{ state === 'idle' ? '' : copyText }}</span>
          </button>
        </div>
      </header>
      <TabsContent value="body" class="capture-pane__content">
        <p v-if="capturedBody.truncated" class="capture-pane__notice">
          <Scissors :size="12" aria-hidden="true" />
          <span>
            Truncated: {{ formatBytes(capturedBody.truncated.totalBytes) }} in total,
            {{ capturedBody.truncated.keptKb }} KB kept.
          </span>
        </p>
        <p v-if="isPromptsRedacted" class="capture-pane__notice">
          <EyeOff :size="12" aria-hidden="true" />
          <span>Prompts were not captured.</span>
        </p>
        <pre
          v-if="body.trim() !== ''"
          ref="bodyElement"
          class="capture-body"
          role="region"
          :aria-label="`${title} body`"
          tabindex="0"
          >{{ shownBodyText }}</pre>
        <p v-else class="capture-pane__empty">Empty body.</p>
      </TabsContent>
      <TabsContent value="headers" class="capture-pane__content">
        <pre
          v-if="headersView === 'raw' && headerEntries.length > 0"
          ref="headersElement"
          class="capture-body"
          role="region"
          :aria-label="`${title} headers`"
          tabindex="0"
          >{{ headersText }}</pre>
        <dl
          v-else-if="headerEntries.length > 0"
          ref="headersElement"
          class="capture-headers"
          role="region"
          :aria-label="`${title} headers`"
          tabindex="0"
        >
          <div v-for="[name, value] in headerEntries" :key="name">
            <dt>{{ name }}</dt>
            <dd>{{ value }}</dd>
          </div>
        </dl>
        <p v-else class="capture-pane__empty">No headers.</p>
      </TabsContent>
    </TabsRoot>
  </section>
</template>
