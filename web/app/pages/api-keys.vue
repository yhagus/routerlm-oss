<script setup lang="ts">
import { Ban, Copy, DatabaseZap, KeyRound, Layers, Pencil, Plus, RefreshCw } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import type { RowAction } from '~/components/RowActionsMenu.vue';
import { type ActiveFilter, listFilterTokens } from '~/lib/activeFilters';
import { apiErrorMessage } from '~/lib/api';
import {
  allowedAccessLabel,
  API_KEY_CONFIRM_COPY,
  API_KEY_STATUS_LABELS,
  type ApiKeyConfirmKind,
  type ApiKeyStatus,
  type ApiKeySummary,
  apiKeyStatus,
  type CreatedApiKey,
  isIntegrationOwned,
  type ModelAllowanceSummary,
  type ModelChoice,
  modelAllowanceName,
  modelAllowancePriorityLabel,
  modelAllowanceTargetsLabel,
  requestRateLabel,
  spendLimitLabel,
} from '~/lib/api-keys';
import { concurrencyLimitLabel } from '~/lib/concurrencyLimit';
import { actionsColumn, type DataTableColumn } from '~/lib/dataTable';
import { dateFormat } from '~/lib/dateFormats';

useHead({ title: 'API Keys' });

const API_KEY_STATUSES = ['active', 'expired', 'revoked'] as const satisfies ApiKeyStatus[];
const DEFAULT_HIDDEN_COLUMNS = ['created'];
const statusFilterOptions = API_KEY_STATUSES.map((status) => ({
  label: API_KEY_STATUS_LABELS[status],
  value: status,
}));

const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const {
  data: apiKeys,
  error: loadError,
  status: apiKeysStatus,
  refresh,
} = useDashboardApi<ApiKeySummary[]>('/api-keys');
const { data: modelChoices, status: modelChoicesStatus } =
  useDashboardApi<ModelChoice[]>('/api-keys/model-choices');

const isLoadingApiKeys = computed(() => apiKeysStatus.value === 'pending' && !apiKeys.value);
const isLoadingModelChoices = computed(
  () => modelChoicesStatus.value === 'pending' && !modelChoices.value,
);

function formatDate(value: string | null, whenNull: string): string {
  return value ? dateFormat.format(new Date(value)) : whenNull;
}

interface ApiKeyRow extends ApiKeySummary {
  status: ApiKeyStatus;
}

const rows = computed<ApiKeyRow[]>(() =>
  (apiKeys.value ?? []).map((apiKey) => ({ ...apiKey, status: apiKeyStatus(apiKey, Date.now()) })),
);

const statusFilter = useQueryList('status', {
  isValid: oneOf(API_KEY_STATUSES),
  order: API_KEY_STATUSES,
});
const {
  integrationFilter,
  customerFilter,
  integrationOptions,
  ownerFilterTokens,
  clearOwnerFilters,
} = useOwnerFilters();

const activeFilters = computed<ActiveFilter[]>(() => [
  ...listFilterTokens('Status', statusFilter, statusFilterOptions),
  ...ownerFilterTokens.value,
]);

function matchesFilters(row: ApiKeyRow): boolean {
  const statuses = statusFilter.value;
  const integrationIds = integrationFilter.value;
  if (statuses.length > 0 && !statuses.includes(row.status)) return false;
  if (integrationIds.length > 0 && !integrationIds.includes(row.integration?.id ?? '')) {
    return false;
  }
  return customerFilter.value === '' || row.customerId === customerFilter.value;
}

const filteredRows = computed(() => rows.value.filter(matchesFilters));

function customerOf(apiKey: ApiKeyRow): { label: string; note?: string } {
  return {
    label: apiKey.customerId ?? '—',
    note: apiKey.integration?.name,
  };
}

function allowanceNoteOf(apiKey: ApiKeyRow): string {
  const names = apiKey.modelAllowances.map(allowanceNoteEntryOf);
  return names.length === 0 ? '' : `Allowances · ${names.join(' · ')}`;
}

function allowanceNoteEntryOf(allowance: ModelAllowanceSummary): string {
  const name = `${modelAllowanceName(allowance)}: ${modelAllowanceTargetsLabel(allowance)}`;
  return allowance.priority === null
    ? name
    : `${name} (${modelAllowancePriorityLabel(allowance.priority)})`;
}

function limitsNoteOf(apiKey: ApiKeyRow): string {
  if (apiKey.requestRate === null && apiKey.concurrencyLimit === null) {
    return 'No rate or concurrency limit';
  }
  const rate = apiKey.requestRate === null ? 'No rate limit' : requestRateLabel(apiKey);
  const concurrency =
    apiKey.concurrencyLimit === null
      ? 'No concurrency limit'
      : concurrencyLimitLabel(apiKey.concurrencyLimit);
  return `${rate} · ${concurrency}`;
}

function clearFilters(): void {
  statusFilter.value = [];
  clearOwnerFilters();
}

const columns: DataTableColumn<ApiKeyRow>[] = [
  {
    id: 'key',
    header: 'Key',
    enableHiding: false,
    accessorFn: (row) =>
      `${row.name}\nrlm_${row.keyId}\n${row.directUpstreamAccess ? 'Upstream' : ''}\n${row.responseCache ? 'Response Cache' : ''}`,
  },
  {
    id: 'customer',
    header: 'Customer',
    accessorFn: (row) => `${row.customerId ?? ''}\n${row.integration?.name ?? ''}`,
  },
  {
    id: 'access',
    header: 'Access',
    accessorFn: (row) =>
      `${allowedAccessLabel(row)}\n${row.modelAllowances.map(modelAllowanceName).join('\n')}`,
  },
  {
    id: 'limits',
    header: 'Limits',
    accessorFn: (row) =>
      `${row.spendLimit ?? ''}\n${row.spent}\n${row.requestRate ?? ''}\n${row.concurrencyLimit ?? ''}\n${limitsNoteOf(row)}`,
  },
  {
    id: 'created',
    header: 'Created',
    accessorFn: (row) => `${row.createdAt}\n${row.createdBy?.email ?? ''}`,
  },
  {
    id: 'expires',
    header: 'Expires',
    accessorFn: (row) => `${row.expiresAt ?? ''}\n${row.lastRotatedAt ?? ''}`,
  },
  { id: 'status', header: 'Status', accessorFn: (row) => row.status },
  actionsColumn(),
];

const historyOf = ref<ApiKeySummary | null>(null);
const isHistoryOpen = computed({
  get: () => historyOf.value !== null,
  set: (isOpen) => {
    if (!isOpen) historyOf.value = null;
  },
});

const editing = ref<ApiKeySummary | undefined>(undefined);
const isFormOpen = ref(false);

function openCreateDialog(): void {
  editing.value = undefined;
  isFormOpen.value = true;
}

function openEditDialog(apiKey: ApiKeySummary): void {
  editing.value = apiKey;
  isFormOpen.value = true;
}

const allowancesOf = ref<ApiKeySummary | null>(null);
const resumeAllowancesAfterEdit = ref(false);
const isAllowancesOpen = computed({
  get: () => allowancesOf.value !== null,
  set: (isOpen) => {
    if (!isOpen) allowancesOf.value = null;
  },
});

function openAllowancesDialog(apiKey: ApiKeySummary): void {
  isFormOpen.value = false;
  allowancesOf.value = apiKey;
}

function editKeyFromAllowances(): void {
  const apiKey = allowancesOf.value;
  if (!apiKey) return;
  resumeAllowancesAfterEdit.value = true;
  allowancesOf.value = null;
  openEditDialog(apiKey);
}

watch(isFormOpen, (isOpen) => {
  if (!isOpen) resumeAllowancesAfterEdit.value = false;
});

async function handleAllowancesSaved(): Promise<void> {
  allowancesOf.value = null;
  showToast('Saved Model Allowances');
  await refresh();
}

async function handleAllowancesKeyUpdated(apiKey: ApiKeySummary): Promise<void> {
  showToast(`Listed every current Model on ${apiKey.name}`);
  await refresh();
  if (allowancesOf.value?.id === apiKey.id) {
    allowancesOf.value = apiKeys.value?.find((key) => key.id === apiKey.id) ?? apiKey;
  }
}

async function handleCreated(apiKey: CreatedApiKey): Promise<void> {
  isFormOpen.value = false;
  revealed.value = { apiKey, verb: 'created' };
  await refresh();
}

async function handleUpdated(apiKey: ApiKeySummary): Promise<void> {
  const shouldResumeAllowances = resumeAllowancesAfterEdit.value;
  resumeAllowancesAfterEdit.value = false;
  isFormOpen.value = false;
  showToast(`Saved ${apiKey.name}`);
  await refresh();
  if (shouldResumeAllowances) {
    allowancesOf.value = apiKeys.value?.find((key) => key.id === apiKey.id) ?? apiKey;
  }
}

const revealed = ref<{ apiKey: CreatedApiKey; verb: 'created' | 'rotated' } | null>(null);
const isRevealOpen = computed({
  get: () => revealed.value !== null,
  set: (isOpen) => {
    if (!isOpen) revealed.value = null;
  },
});

async function writeToClipboard(key: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(key);
    showToast(done);
  } catch {
    showToast("Couldn't copy. Select the key and copy it yourself.");
  }
}

function selectAll(event: FocusEvent): void {
  if (event.target instanceof HTMLInputElement) event.target.select();
}

async function copyApiKey(apiKey: ApiKeySummary): Promise<void> {
  try {
    const { key } = await $dashboardApi<{ key: string }>(`/api-keys/${apiKey.id}/key`);
    await writeToClipboard(key, `Copied ${apiKey.name}`);
  } catch (error) {
    showToast(apiErrorMessage(error, `Couldn't copy ${apiKey.name}.`));
  }
}

type Confirmation = { kind: ApiKeyConfirmKind; apiKey: ApiKeySummary };
const confirming = ref<Confirmation | null>(null);
const isConfirming = ref(false);
const confirmError = ref('');
const isConfirmOpen = computed({
  get: () => confirming.value !== null,
  set: (isOpen) => {
    if (!isOpen) confirming.value = null;
  },
});

async function confirmAction(): Promise<void> {
  const current = confirming.value;
  if (!current) return;
  isConfirming.value = true;
  confirmError.value = '';
  try {
    if (current.kind === 'rotate') {
      const rotated = await $dashboardApi<CreatedApiKey>(`/api-keys/${current.apiKey.id}/rotate`, {
        method: 'POST',
      });
      confirming.value = null;
      revealed.value = { apiKey: rotated, verb: 'rotated' };
      await refresh();
    } else if (current.kind === 'revoke') {
      await $dashboardApi(`/api-keys/${current.apiKey.id}/revoke`, { method: 'POST' });
      showToast(`Revoked ${current.apiKey.name}`);
      confirming.value = null;
      await refresh();
    } else {
      await $dashboardApi(`/api-keys/${current.apiKey.id}/response-cache/clear`, {
        method: 'POST',
      });
      showToast(`Cleared the Response Cache of ${current.apiKey.name}`);
      confirming.value = null;
    }
  } catch (error) {
    confirmError.value = apiErrorMessage(error, API_KEY_CONFIRM_COPY[current.kind].failed);
  } finally {
    isConfirming.value = false;
  }
}

type ApiKeyActionId = 'copy' | 'edit' | 'allowances' | ApiKeyConfirmKind;

const REVOKE_ACTION: RowAction<ApiKeyActionId> = {
  id: 'revoke',
  label: 'Revoke',
  icon: Ban,
  isDestructive: true,
};

const CLEAR_RESPONSE_CACHE_ACTION: RowAction<ApiKeyActionId> = {
  id: 'clearResponseCache',
  label: 'Clear Response Cache',
  icon: DatabaseZap,
};

function actionsFor(apiKey: ApiKeyRow): RowAction<ApiKeyActionId>[] {
  const responseCacheActions = apiKey.responseCache ? [CLEAR_RESPONSE_CACHE_ACTION] : [];
  if (isIntegrationOwned(apiKey)) return [...responseCacheActions, REVOKE_ACTION];
  return [
    {
      id: 'copy',
      label: 'Copy key',
      icon: Copy,
      isDisabled: !apiKey.isCopyable,
      hint: apiKey.isCopyable ? undefined : 'Made before keys were kept. Rotate it to copy.',
    },
    { id: 'edit', label: 'Edit', icon: Pencil },
    { id: 'allowances', label: 'Model Allowances', icon: Layers },
    { id: 'rotate', label: 'Rotate key', icon: RefreshCw },
    ...responseCacheActions,
    REVOKE_ACTION,
  ];
}

function handleAction(apiKey: ApiKeyRow, id: ApiKeyActionId): void {
  if (id === 'copy') {
    void copyApiKey(apiKey);
  } else if (id === 'edit') {
    openEditDialog(apiKey);
  } else if (id === 'allowances') {
    openAllowancesDialog(apiKey);
  } else {
    confirmError.value = '';
    confirming.value = { kind: id, apiKey };
  }
}
</script>

<template>
  <div class="page-view">
    <PageHeading
      title="API Keys"
      description="Credentials client applications use to call the gateway."
    >
      <button class="button button--primary" type="button" @click="openCreateDialog">
        <Plus :size="14" /> Create API Key
      </button>
    </PageHeading>

    <DataTable
      table-id="api-keys"
      label="API Keys"
      search-placeholder="Search name, key id, Integration, Customer, Model or creator"
      :columns="columns"
      :default-hidden-columns="DEFAULT_HIDDEN_COLUMNS"
      :rows="filteredRows"
      :get-row-id="(row) => row.id"
      :row-class="(row) => ({ 'row--receded': row.status !== 'active' })"
      :is-loading="isLoadingApiKeys"
      :error="loadError"
      :refresh="refresh"
      :filters="activeFilters"
      @clear-filters="clearFilters"
    >
      <template #filters>
        <div class="data-table-filter">
          <span class="data-table-filter__label" aria-hidden="true">Status</span>
          <AppMultiSelect
            v-model="statusFilter"
            :options="statusFilterOptions"
            label="Filter by status"
            placeholder="Any status"
            noun="statuses"
          />
        </div>
        <OwnerFilterFields
          v-model:integration-ids="integrationFilter"
          v-model:customer-id="customerFilter"
          :integration-options="integrationOptions"
        />
      </template>
      <template #cell-key="{ row: apiKey }">
        <div class="table-entity">
          <span class="key-icon"><KeyRound :size="15" /></span>
          <span class="table-entity__stack">
            <span class="table-entity__name">
              <strong class="api-key-name" :title="apiKey.name">{{ apiKey.name }}</strong>
              <span
                v-if="apiKey.directUpstreamAccess"
                class="status-badge"
                title="Can call Upstream Models directly as upstream/<provider>/<model>"
                >Upstream</span
              >
              <span
                v-if="apiKey.responseCache"
                class="status-badge"
                title="Answers exact repeats of a non-streamed chat request from the Response Cache"
                >Response Cache</span
              >
            </span>
            <span class="cell-note tabular api-key-id" :title="`rlm_${apiKey.keyId}_…`"
              >rlm_…{{ apiKey.keyId.slice(-6) }}</span
            >
          </span>
        </div>
      </template>
      <template #cell-customer="{ row: apiKey }">
        <span class="cell-ellipsis tabular" :title="customerOf(apiKey).label">{{
          customerOf(apiKey).label
        }}</span>
        <span v-if="customerOf(apiKey).note" class="cell-note">{{ customerOf(apiKey).note }}</span>
      </template>
      <template #cell-access="{ row: apiKey }">
        <span class="models-summary" :title="allowedAccessLabel(apiKey)">{{
          allowedAccessLabel(apiKey)
        }}</span>
        <span
          v-if="apiKey.modelAllowances.length"
          class="cell-note cell-ellipsis cell-ellipsis--wide"
          :title="allowanceNoteOf(apiKey)"
        >
          {{ allowanceNoteOf(apiKey) }}
        </span>
      </template>
      <template #cell-limits="{ row: apiKey }">
        <span class="tabular">{{ spendLimitLabel(apiKey) }}</span>
        <span class="cell-note tabular">{{ limitsNoteOf(apiKey) }}</span>
      </template>
      <template #cell-created="{ row: apiKey }">
        <span class="tabular">{{ formatDate(apiKey.createdAt, '—') }}</span>
        <span v-if="apiKey.createdBy" class="cell-note">{{ apiKey.createdBy.email }}</span>
      </template>
      <template #cell-expires="{ row: apiKey }">
        <span class="tabular">{{ formatDate(apiKey.expiresAt, 'Never') }}</span>
        <button
          v-if="apiKey.lastRotatedAt"
          class="cell-note api-key-rotated tabular"
          type="button"
          :aria-label="`Rotation history of ${apiKey.name}, last rotated ${formatDate(apiKey.lastRotatedAt, '')}`"
          @click="historyOf = apiKey"
        >
          Rotated {{ formatDate(apiKey.lastRotatedAt, '') }}
        </button>
      </template>
      <template #cell-status="{ row: apiKey }">
        <span
          class="status-badge"
          :class="apiKey.status === 'active' ? 'status-badge--good' : 'status-badge--bad'"
          >{{ API_KEY_STATUS_LABELS[apiKey.status] }}</span
        >
      </template>
      <template #cell-actions="{ row: apiKey }">
        <div class="row-actions">
          <RowActionsMenu
            v-if="apiKey.status !== 'revoked'"
            :label="`Actions for ${apiKey.name}`"
            :actions="actionsFor(apiKey)"
            @select="(id) => handleAction(apiKey, id)"
          />
        </div>
      </template>
      <template #empty>
        <EmptyState :icon="KeyRound">
          <strong>No API Keys yet.</strong>
        </EmptyState>
      </template>
    </DataTable>

    <ApiKeyRotationsDialog v-if="historyOf" v-model:open="isHistoryOpen" :api-key="historyOf" />

    <ApiKeyFormDialog
      v-model:open="isFormOpen"
      :api-key="editing"
      :model-choices="modelChoices ?? undefined"
      :is-loading-model-choices="isLoadingModelChoices"
      @created="handleCreated"
      @updated="handleUpdated"
    />

    <ModelAllowancesDialog
      v-if="allowancesOf"
      v-model:open="isAllowancesOpen"
      :api-key="allowancesOf"
      :model-choices="modelChoices ?? undefined"
      @saved="handleAllowancesSaved"
      @key-updated="handleAllowancesKeyUpdated"
      @choose-models="editKeyFromAllowances"
    />

    <AppDialog
      v-if="revealed"
      v-model:open="isRevealOpen"
      :title="`${revealed.apiKey.name} ${revealed.verb}`"
      :description="
        revealed.verb === 'rotated'
          ? 'Give this key to the clients that used the old one, which no longer works. You can copy it again later from the row menu.'
          : 'Give this key to the client application. You can copy it again later from the row menu.'
      "
    >
      <div class="key-reveal">
        <input
          class="text-input key-reveal__value tabular"
          type="text"
          :value="revealed.apiKey.key"
          aria-label="API Key"
          readonly
          @focus="selectAll"
        />
        <button
          class="button"
          type="button"
          @click="writeToClipboard(revealed.apiKey.key, 'API Key copied')"
        >
          <Copy :size="14" /> Copy
        </button>
      </div>
      <div class="dialog__actions">
        <button class="button button--primary" type="button" @click="revealed = null">Done</button>
      </div>
    </AppDialog>

    <AppDialog
      v-if="confirming"
      v-model:open="isConfirmOpen"
      :title="API_KEY_CONFIRM_COPY[confirming.kind].title"
      :description="API_KEY_CONFIRM_COPY[confirming.kind].description(confirming.apiKey.name)"
    >
      <p v-if="confirmError" class="form__error" role="alert">{{ confirmError }}</p>
      <div class="dialog__actions">
        <button class="button" type="button" @click="confirming = null">Cancel</button>
        <button
          class="button"
          :class="confirming.kind === 'revoke' ? 'button--danger' : 'button--primary'"
          type="button"
          :disabled="isConfirming"
          @click="confirmAction"
        >
          {{ API_KEY_CONFIRM_COPY[confirming.kind].action }}
        </button>
      </div>
    </AppDialog>
  </div>
</template>
