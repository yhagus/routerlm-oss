<script setup lang="ts">
import { apiErrorMessage } from '~/lib/api';
import type { ModelDetail, Persona } from '~/lib/routing';

const props = defineProps<{ model: ModelDetail; persona?: Persona }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const example =
  'You are {{model_name}}, a helpful assistant from {{group_name}}. You specialize in software engineering and communicate clearly and concisely.';
const name = ref(props.persona?.name ?? '');
const instructions = ref(props.persona?.instructions ?? '');
const saving = ref(false);
const errorMessage = ref('');

const changes = computed(() => {
  const fields: { name?: string; instructions?: string } = {};
  if (name.value.trim() !== props.persona?.name) fields.name = name.value.trim();
  if (instructions.value !== props.persona?.instructions) fields.instructions = instructions.value;
  return fields;
});
const hasChanges = computed(() => Object.keys(changes.value).length > 0);

async function save() {
  if (saving.value || !hasChanges.value) return;
  saving.value = true;
  errorMessage.value = '';
  const path = `/models/${props.model.id}/personas`;
  try {
    await $dashboardApi(props.persona ? `${path}/${props.persona.id}` : path, {
      method: props.persona ? 'PATCH' : 'POST',
      body: changes.value,
    });
    showToast(props.persona ? 'Saved Persona' : 'Added Persona');
    emit('saved');
    emit('close');
  } catch (error) {
    errorMessage.value = apiErrorMessage(error, "Couldn't save Persona.");
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppDialog
    extra-wide
    :open="true"
    @update:open="!saving && emit('close')"
    :title="persona ? 'Edit Persona' : 'Add Persona'"
    description="Use the public Model Name and the group requested by the client. Group variables are empty for requests without a group."
  >
    <form class="form" @submit.prevent="save">
      <div class="form__grid">
        <div class="form" style="align-content: start">
          <label class="field">
            <span class="field__label">Name</span>
            <input class="text-input" v-model="name" maxlength="100" required />
          </label>
          <label class="field">
            <span class="field__label">Instructions</span>
            <textarea
              class="text-input text-area"
              v-model="instructions"
              :placeholder="persona ? undefined : example"
              rows="6"
              maxlength="16000"
              required
            />
            <span class="field__note" v-pre
              >Variables: {{model_name}}, {{group_name}}, {{group_slug}}</span
            >
          </label>
        </div>
        <ModelPersonaPreview :model="model" :instructions="instructions" />
      </div>
      <p v-if="errorMessage" class="form__error" role="alert">{{ errorMessage }}</p>
      <div class="dialog__actions">
        <button type="button" class="button" :disabled="saving" @click="emit('close')">
          Cancel
        </button>
        <button
          type="submit"
          class="button button--primary"
          :disabled="saving || !hasChanges || !name.trim() || !instructions.trim()"
        >
          Save
        </button>
      </div>
    </form>
  </AppDialog>
</template>
