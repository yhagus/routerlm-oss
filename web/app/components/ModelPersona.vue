<script setup lang="ts">
import { apiErrorMessage } from '~/lib/api';
import type { ModelDetail } from '~/lib/routing';

const props = defineProps<{ model: ModelDetail }>();
const emit = defineEmits<{ refresh: [] }>();
const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();

const enabled = ref(props.model.personaEnabled);
const saving = ref(false);
const saveError = ref('');
watch(
  () => props.model.personaEnabled,
  (value) => {
    enabled.value = value;
  },
);

async function togglePersona(): Promise<void> {
  saving.value = true;
  saveError.value = '';
  try {
    await $dashboardApi(`/models/${props.model.id}`, {
      method: 'PATCH',
      body: { personaEnabled: enabled.value },
    });
    showToast(`Turned Persona ${enabled.value ? 'on' : 'off'}`);
    emit('refresh');
  } catch (error) {
    enabled.value = props.model.personaEnabled;
    saveError.value = apiErrorMessage(error, "Couldn't save Persona.");
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section class="model-advanced__section" aria-labelledby="model-persona-heading">
    <h3 id="model-persona-heading">Persona</h3>
    <p class="model-advanced__intro">
      Guide how this Model introduces itself across Routes. Persona adds input tokens and asks the
      Model to keep upstream details private. It cannot guarantee secrecy.
    </p>
    <label class="check-field">
      <input v-model="enabled" type="checkbox" :disabled="saving" @change="togglePersona" />
      Enable Persona
    </label>
    <p v-if="saveError" class="form__error" role="alert">{{ saveError }}</p>
    <label class="check-field">
      <input type="radio" name="persona" checked />
      Default persona <span class="chip">Built-in</span>
    </label>
    <p class="model-advanced__intro">
      When asked, the assistant introduces itself as {{ model.name }} in the user's language and
      includes the group only if the request names one.
    </p>
  </section>
</template>
