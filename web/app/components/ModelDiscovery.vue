<script setup lang="ts">
import { Download } from '@lucide/vue';
import { apiErrorMessage } from '~/lib/api';
import {
  isGlobal,
  CAPABILITY_LABELS,
  type Capability,
  PROTOCOL_LABELS,
  MODEL_KIND_LABELS,
  type Provider,
  type ProviderAccount,
} from '~/lib/upstream';

interface Row {
  id: string;
  model?: { id: string; capabilities?: Capability[] };
  status: 'New' | 'Invalid' | 'Update available' | 'Unchanged';
  reason?: string;
}
interface Preview {
  revision: string;
  url: string;
  more: boolean;
  rows: Row[];
}
interface Counts {
  created: number;
  updated: number;
  unchanged: number;
}
const props = defineProps<{
  providers: Provider[];
  accounts?: ProviderAccount[] | null;
  refresh: () => Promise<unknown>;
}>();
const { $dashboardApi } = useNuxtApp();
const open = ref(false);
const custom = computed(() => props.providers.filter((p) => !isGlobal(p)));
const providerId = ref('');
const protocol = ref('');
const accountId = ref('');
const provider = computed(() => custom.value.find((p) => p.id === providerId.value));
const endpoints = computed(() => provider.value?.endpoints ?? []);
const endpoint = computed(() => endpoints.value.find((e) => e.protocol === protocol.value));
const accountOptions = computed(() => [
  { label: 'No authentication', value: '' },
  ...(props.accounts ?? [])
    .filter((a) => a.providerId === providerId.value && a.isEnabled)
    .map((a) => ({ value: a.id, label: a.name })),
]);
const preview = ref<Preview>();
const selected = ref(new Set<string>());
const search = ref('');
const error = ref('');
const summary = ref<Counts>();
const busy = ref<'fetch' | 'save'>();
const visible = computed(
  () =>
    preview.value?.rows.filter((row) =>
      row.id.toLowerCase().includes(search.value.trim().toLowerCase()),
    ) ?? [],
);
function selectable(row: Row) {
  return row.status === 'New' || row.status === 'Update available';
}
const choices = computed(() => visible.value.filter(selectable));
const all = computed(
  () => choices.value.length > 0 && choices.value.every((row) => selected.value.has(row.id)),
);
function toggleAll() {
  const remove = all.value;
  for (const row of choices.value) {
    if (remove) selected.value.delete(row.id);
    else selected.value.add(row.id);
  }
}
function clearPreview() {
  preview.value = undefined;
  summary.value = undefined;
  search.value = '';
  error.value = '';
  selected.value.clear();
}
function chooseProvider(id: string) {
  providerId.value = id;
  protocol.value = endpoints.value.length === 1 ? (endpoints.value[0]?.protocol ?? '') : '';
  accountId.value = '';
  clearPreview();
}
function start() {
  chooseProvider(custom.value.length === 1 ? (custom.value[0]?.id ?? '') : '');
  open.value = true;
}
async function discover() {
  clearPreview();
  busy.value = 'fetch';
  try {
    const result = await $dashboardApi<Preview>('/upstream-models/discover', {
      method: 'POST',
      body: {
        providerId: providerId.value,
        protocol: protocol.value,
        accountId: accountId.value || undefined,
      },
    });
    preview.value = result;
    selected.value = new Set(result.rows.filter(selectable).map((row) => row.id));
  } catch (caught) {
    error.value = apiErrorMessage(caught, 'Could not fetch models. Check the endpoint and retry.');
  } finally {
    busy.value = undefined;
  }
}
async function save() {
  if (!preview.value) return;
  busy.value = 'save';
  error.value = '';
  try {
    const models = preview.value.rows
      .filter((row) => selectable(row) && selected.value.has(row.id))
      .map((row) => row.model);
    summary.value = await $dashboardApi<Counts>('/upstream-models/bulk-upsert', {
      method: 'POST',
      body: {
        providerId: providerId.value,
        protocol: protocol.value,
        revision: preview.value.revision,
        models,
      },
    });
    preview.value = undefined;
    await props.refresh();
  } catch (caught) {
    error.value = apiErrorMessage(
      caught,
      summary.value
        ? 'Models saved. Reload to refresh the list.'
        : 'Could not save models. Fetch again and retry.',
    );
  } finally {
    busy.value = undefined;
  }
}
</script>
<template>
  <button v-if="custom.length" type="button" class="button" :disabled="!!busy" @click="start">
    <Download :size="14" /> Fetch models
  </button>
  <AppDialog
    v-model:open="open"
    wide
    title="Fetch models"
    description="Review the provider’s list before saving. New models start disabled. Existing settings are preserved."
  >
    <div class="form">
      <fieldset class="discovery-fields" :disabled="!!busy">
        <div class="field">
          <span class="field__label">Custom Provider</span>
          <AppSelect
            :model-value="providerId"
            label="Custom Provider"
            searchable
            :options="custom.map((p) => ({ label: p.name, value: p.id }))"
            @update:model-value="chooseProvider"
          />
        </div>
        <div v-if="provider" class="field">
          <span class="field__label">Endpoint</span>
          <AppSelect
            v-model="protocol"
            label="Endpoint"
            :options="
              endpoints.map((e) => ({
                label: MODEL_KIND_LABELS[e.kind] + ' · ' + PROTOCOL_LABELS[e.protocol],
                value: e.protocol,
              }))
            "
            @update:model-value="clearPreview"
          />
        </div>
        <div v-if="provider" class="field">
          <span class="field__label">Authentication</span>
          <AppSelect
            v-model="accountId"
            label="Authentication"
            :options="accountOptions"
            @update:model-value="clearPreview"
          />
        </div>
        <button
          class="button"
          :class="{ 'button--primary': !preview }"
          type="button"
          :disabled="!endpoint || !!busy"
          @click="discover"
        >
          {{
            busy === 'fetch'
              ? 'Fetching…'
              : preview
                ? 'Fetch again'
                : error
                  ? 'Retry'
                  : 'Fetch models'
          }}
        </button>
      </fieldset>
      <p v-if="error" class="form__error" role="alert">{{ error }}</p>
      <p v-if="summary" role="status">
        {{ summary.created }} created · {{ summary.updated }} updated ·
        {{ summary.unchanged }} unchanged
      </p>
      <template v-if="preview && endpoint">
        <p class="source">{{ MODEL_KIND_LABELS[endpoint.kind] }} · {{ preview.url }}</p>
        <p v-if="preview.more" role="status">
          The provider has more pages. Only the first page is shown.
        </p>
        <p v-if="!preview.rows.length" role="status">The provider returned no models.</p>
        <template v-else>
          <input
            v-model="search"
            type="search"
            class="text-input"
            aria-label="Search model IDs"
            placeholder="Search model IDs"
          />
          <div class="results">
            <table>
              <thead>
                <tr>
                  <th>
                    <label
                      ><input
                        type="checkbox"
                        :disabled="!choices.length || !!busy"
                        :checked="all"
                        @change="toggleAll"
                      />
                      Select all</label
                    >
                  </th>
                  <th>Model ID</th>
                  <th>Detected capabilities</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, index) in visible" :key="index">
                  <td>
                    <input
                      v-model="selected"
                      type="checkbox"
                      :value="row.id"
                      :aria-label="'Select ' + row.id"
                      :disabled="!selectable(row) || !!busy"
                    />
                  </td>
                  <td>{{ row.id }}</td>
                  <td>
                    {{
                      row.model?.capabilities
                        ?.map((capability) => CAPABILITY_LABELS[capability])
                        .join(', ') || '—'
                    }}
                  </td>
                  <td>{{ row.status }}<small v-if="row.reason">{{ row.reason }}</small></td>
                </tr>
              </tbody>
            </table>
            <p v-if="!visible.length">No matching models.</p>
          </div>
        </template>
      </template>
      <div class="dialog__actions">
        <button type="button" class="button" :disabled="!!busy" @click="open = false">
          {{ summary ? 'Done' : 'Cancel' }}
        </button>
        <button
          v-if="preview?.rows.length"
          type="button"
          class="button button--primary"
          :disabled="!selected.size || !!busy"
          @click="save"
        >
          {{
            busy === 'save'
              ? 'Saving…'
              : `Upsert ${selected.size} ${selected.size === 1 ? 'model' : 'models'}`
          }}
        </button>
      </div>
    </div>
  </AppDialog>
</template>
<style scoped>
.discovery-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
  align-items: end;
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.results {
  max-height: 36vh;
  overflow: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
  font-size: 13px;
}
th,
td {
  padding: 9px 6px;
  border-bottom: 1px solid var(--line-soft);
  overflow-wrap: anywhere;
}
th:first-child {
  white-space: nowrap;
}
.source,
small {
  display: block;
  color: var(--muted);
  overflow-wrap: anywhere;
}
</style>
