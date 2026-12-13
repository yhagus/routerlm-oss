<script setup lang="ts">
import { apiErrorMessage } from '~/lib/api';
import type { ModelDetail } from '~/lib/routing';

type Preview = { concealment: string; persona: string; shadowed?: boolean };

const props = defineProps<{ model: ModelDetail; instructions: string }>();
const { $dashboardApi } = useNuxtApp();
const groupId = ref('bare');
const options = computed(() => [
  { value: 'bare', label: 'Bare request' },
  ...props.model.groups.map(({ id, name, slug }) => ({
    value: id,
    label: `${name} (${slug}/${props.model.name})`,
  })),
]);
const preview = ref<Preview>();
const errorMessage = ref('');

watchEffect((onCleanup) => {
  const instructions = props.instructions;
  const group = groupId.value;
  const path = `/models/${props.model.id}/personas/preview`;
  preview.value = undefined;
  errorMessage.value = '';
  if (!instructions.trim()) return;

  const controller = new AbortController();
  const timer = setTimeout(async () => {
    try {
      const result = await $dashboardApi<Preview>(path, {
        method: 'POST',
        body: { instructions, groupId: group === 'bare' ? undefined : group },
        signal: controller.signal,
      });
      if (!controller.signal.aborted) preview.value = result;
    } catch (error) {
      if (!controller.signal.aborted)
        errorMessage.value = apiErrorMessage(error, "Couldn't preview Persona.");
    }
  }, 250);
  onCleanup(() => {
    clearTimeout(timer);
    controller.abort();
  });
});
</script>

<template>
  <section class="form persona-preview" aria-label="Persona preview">
    <div class="field">
      <span class="field__label">Preview request</span>
      <AppSelect v-model="groupId" :options="options" label="Preview request" />
    </div>
    <p v-if="errorMessage" role="alert" class="form__error">{{ errorMessage }}</p>
    <template v-else-if="preview">
      <p v-if="preview.shadowed" role="alert" class="form__error">
        Another Model has this exact request name. Requests go to that Model and won’t use the
        Persona shown here.
      </p>
      <div class="field">
        <span class="field__label">Concealment instructions</span>
        <p>{{ preview.concealment }}</p>
      </div>
      <div class="field">
        <span class="field__label">Resolved Persona</span>
        <p class="persona-preview__text">{{ preview.persona }}</p>
      </div>
    </template>
    <p v-else class="field__note">
      {{ instructions.trim() ? 'Updating preview…' : 'Enter instructions to preview the prompt.' }}
    </p>
  </section>
</template>

<style scoped>
.persona-preview {
  align-content: start;
  overflow-wrap: anywhere;
  line-height: 1.55;
}
.persona-preview__text {
  max-height: 12rem;
  overflow-y: auto;
  white-space: pre-wrap;
}
</style>
