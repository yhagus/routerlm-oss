<script setup lang="ts">
import { ref } from 'vue';
import { apiErrorMessage } from '~/lib/api';

interface CatalogChoice {
  slug: string;
  name: string;
  termsRisk: boolean;
  status: 'available' | 'added' | 'slug-taken';
}

const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ saved: [] }>();
const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const path = '/providers/catalog';
const { data: choices, status, error, refresh } = useDashboardApi<CatalogChoice[]>(path);
const selected = ref<string[]>([]);
const saving = ref(false);
const saveError = ref('');

async function addSelected(): Promise<void> {
  if (saving.value || !selected.value.length) return;
  saving.value = true;
  saveError.value = '';
  try {
    const { createdProviders } = await $dashboardApi<{ createdProviders: number }>(path, {
      method: 'POST',
      body: { slugs: selected.value },
    });
    showToast(
      `Added ${createdProviders} ${createdProviders === 1 ? 'Provider' : 'Providers'} from the Catalog`,
    );
    open.value = false;
    emit('saved');
  } catch (cause) {
    saveError.value = apiErrorMessage(cause, "Couldn't add the selected Providers.");
    selected.value = [];
    await refresh();
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppDialog
    v-model:open="open"
    title="Add from Catalog"
    description="Select optional Providers to enable for all workspaces. Future seeds add new models automatically."
  >
    <AppSpinner v-if="status === 'pending'" label="Loading Providers" />
    <div v-else-if="error">
      <p class="form__error" role="alert">Couldn't load the Catalog.</p>
      <button class="button" type="button" @click="refresh()">Retry</button>
    </div>
    <p v-else-if="!choices?.length">No optional Providers are available.</p>
    <div v-for="choice in choices" v-else :key="choice.slug" class="field">
      <label class="check-field">
        <input
          v-if="choice.status === 'available'"
          v-model="selected"
          type="checkbox"
          :value="choice.slug"
          :disabled="saving"
        />
        <input v-else type="checkbox" disabled :checked="choice.status === 'added'" />
        {{ choice.name }}
        <span v-if="choice.termsRisk" class="status-badge status-badge--warn">Terms Risk</span>
        <span v-if="choice.status === 'added'">Already added</span>
        <span v-else-if="choice.status === 'slug-taken'">Slug in use</span>
      </label>
    </div>
    <p v-if="saveError" class="form__error" role="alert">{{ saveError }}</p>
    <div class="dialog__actions">
      <button class="button" type="button" :disabled="saving" @click="open = false">Cancel</button>
      <button
        class="button button--primary"
        type="button"
        :disabled="saving || !selected.length || status !== 'success'"
        @click="addSelected"
      >
        {{ saving ? 'Adding…' : `Add selected (${selected.length})` }}
      </button>
    </div>
  </AppDialog>
</template>
