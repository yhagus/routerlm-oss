<script setup lang="ts">
import { apiErrorMessage } from '~/lib/api';
import type { ModelDetail, Persona } from '~/lib/routing';

const props = defineProps<{ model: ModelDetail; refresh: () => Promise<void> }>();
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
const selected = ref(props.model.selectedPersonaId);
const removing = ref<Persona>();
function restore() {
  enabled.value = props.model.personaEnabled;
  selected.value = props.model.selectedPersonaId;
}
watch(() => props.model, restore);

async function save(
  changes: Pick<ModelDetail, 'personaEnabled'> | Pick<ModelDetail, 'selectedPersonaId'>,
) {
  saving.value = true;
  saveError.value = '';
  try {
    await $dashboardApi(`/models/${props.model.id}`, { method: 'PATCH', body: changes });
    showToast(
      'personaEnabled' in changes
        ? `Turned Persona ${enabled.value ? 'on' : 'off'}`
        : 'Saved Persona selection',
    );
    await props.refresh();
  } catch (error) {
    restore();
    saveError.value = apiErrorMessage(error, "Couldn't save Persona.");
  } finally {
    saving.value = false;
  }
}

async function remove(persona: Persona) {
  saving.value = true;
  saveError.value = '';
  try {
    await $dashboardApi(`/models/${props.model.id}/personas/${persona.id}`, { method: 'DELETE' });
    showToast('Deleted Persona');
    await props.refresh();
  } catch (error) {
    saveError.value = apiErrorMessage(error, "Couldn't delete Persona.");
  } finally {
    removing.value = undefined;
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
      <input
        v-model="enabled"
        type="checkbox"
        :disabled="saving"
        @change="save({ personaEnabled: enabled })"
      />
      Enable Persona
    </label>
    <p v-if="saveError" class="form__error" role="alert">{{ saveError }}</p>
    <label class="check-field">
      <input
        type="radio"
        name="persona"
        v-model="selected"
        :value="null"
        :disabled="saving"
        @change="save({ selectedPersonaId: null })"
      />
      Default persona <span class="chip">Built-in</span>
    </label>
    <p class="model-advanced__intro">
      When asked, the assistant introduces itself as {{ model.name }} in the user's language and
      includes the group only if the request names one.
    </p>
    <div v-for="persona in model.personas" :key="persona.id" class="persona-row">
      <label class="check-field">
        <input
          type="radio"
          name="persona"
          v-model="selected"
          :value="persona.id"
          :disabled="saving"
          @change="save({ selectedPersonaId: persona.id })"
        />
        {{ persona.name }}
      </label>
      <button
        class="button"
        type="button"
        :aria-label="`Edit ${persona.name}`"
        :disabled="saving"
        @click="openEditor(persona)"
      >
        Edit
      </button>
      <button
        class="button"
        type="button"
        :disabled="saving"
        :aria-label="`Delete ${persona.name}`"
        @click="removing = persona"
      >
        Delete
      </button>
    </div>
    <AppDialog
      v-if="removing"
      :open="true"
      @update:open="!saving && (removing = undefined)"
      title="Delete Persona?"
      :description="
        removing.id === selected
          ? `Default persona will replace ${removing.name}. This cannot be undone.`
          : `Delete ${removing.name}? This cannot be undone.`
      "
    >
      <div class="dialog__actions">
        <button class="button" type="button" :disabled="saving" @click="removing = undefined">
          Cancel
        </button>
        <button
          class="button button--danger"
          type="button"
          :disabled="saving"
          @click="remove(removing)"
        >
          Delete Persona
        </button>
      </div>
    </AppDialog>
    <div>
      <button class="button" type="button" :disabled="saving" @click="openEditor()">
        Add Persona
      </button>
    </div>
    <ModelPersonaEditor
      v-if="editorOpen"
      :model="model"
      :persona="editing"
      @close="editorOpen = false"
      @saved="refresh()"
    />
  </section>
</template>

<style scoped>
.model-advanced__section > .check-field {
  display: flex;
  width: fit-content;
  margin-bottom: 12px;
}

.persona-row {
  display: flex;
  align-items: center;
  margin-bottom: 10px;
  gap: 0.75rem;
  overflow-wrap: anywhere;
}
.persona-row label {
  flex: 1;
  min-width: 0;
}
</style>
