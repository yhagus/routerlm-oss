<script setup lang="ts">
import { apiErrorMessage } from '~/lib/api';
import type { ModelDetail, Persona } from '~/lib/routing';

const props = defineProps<{ model: ModelDetail }>();
const emit = defineEmits<{ refresh: [] }>();
const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();

const editorOpen = ref(false);
const editing = ref<Persona>();
function openEditor(persona?: Persona) {
  editing.value = persona;
  editorOpen.value = true;
}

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
    <div v-for="persona in model.personas" :key="persona.id" class="persona-row">
      <label class="check-field">
        <input type="radio" name="persona" disabled />
        {{ persona.name }}
      </label>
      <button
        class="button"
        type="button"
        :aria-label="`Edit ${persona.name}`"
        @click="openEditor(persona)"
      >
        Edit
      </button>
    </div>
    <div><button class="button" type="button" @click="openEditor()">Add Persona</button></div>
    <ModelPersonaEditor
      v-if="editorOpen"
      :model="model"
      :persona="editing"
      @close="editorOpen = false"
      @saved="emit('refresh')"
    />
  </section>
</template>

<style scoped>
.persona-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  overflow-wrap: anywhere;
}
</style>
