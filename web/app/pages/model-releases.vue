<script setup lang="ts">
import { CloudOff } from '@lucide/vue';
import {
  CATALOG_GAP_STATUS_OPTIONS,
  CATALOG_GAPS_PATH,
  type CatalogGapPage,
  type CatalogGapStatus,
  isCatalogGapStatus,
  type NewestUpstreamModel,
} from '~/lib/catalogGaps';
import { DATA_TABLE_PAGE_SIZE, type DataTableColumn } from '~/lib/dataTable';
import { dateTimeFormat } from '~/lib/dateFormats';
import { type Provider, mainBaseUrl } from '~/lib/upstream';

definePageMeta({ middleware: 'maintainer-only' });
useHead({ title: 'Model Releases' });

const { data: providers } = useDashboardApi<Provider[]>('/providers');
const providerBySlug = computed(
  () => new Map((providers.value ?? []).map((provider) => [provider.slug, provider])),
);

const search = useQuerySearch();
const page = useQueryPage();
const statusFilter = useQueryParam<CatalogGapStatus>('status', {
  default: 'all',
  isValid: isCatalogGapStatus,
});
watch(statusFilter, () => {
  page.value = 1;
});

const {
  data: gapPage,
  status,
  error: loadError,
  refresh,
} = useDashboardApi<CatalogGapPage>(CATALOG_GAPS_PATH, {
  key: 'model-releases',
  query: computed(() => ({
    q: search.value.trim() || undefined,
    held: statusFilter.value === 'all' ? undefined : statusFilter.value === 'held',
    page: page.value,
    pageSize: DATA_TABLE_PAGE_SIZE,
  })),
});
const isLoading = computed(() => status.value === 'pending' && !gapPage.value);

const checkedAt = computed(() =>
  gapPage.value?.checkedAt ? dateTimeFormat.format(new Date(gapPage.value.checkedAt)) : '',
);
const isUnreachable = computed(
  () => !isLoading.value && !loadError.value && gapPage.value?.checkedAt == null,
);

function pickStatus(value: string): void {
  if (isCatalogGapStatus(value)) statusFilter.value = value;
}

function statusLabel(model: NewestUpstreamModel): string {
  return model.held ? 'In your Catalog' : 'Not in your Catalog';
}

const columns: DataTableColumn<NewestUpstreamModel>[] = [
  { id: 'model', header: 'Model', enableHiding: false },
  { id: 'provider', header: 'Provider' },
  { id: 'releaseDate', header: 'Release date' },
  { id: 'status', header: 'Status', enableHiding: false },
];
</script>

<template>
  <div class="page-view">
    <PageHeading
      title="Model Releases"
      description="Every model models.dev lists for the shipped Providers, and whether your Catalog holds it. A model the Catalog lacks usually ships with the next gateway release."
    />

    <p v-if="isUnreachable" class="filter-note">
      Couldn't reach models.dev to check for new models.
    </p>
    <p v-else-if="checkedAt" class="filter-note">Checked {{ checkedAt }}</p>

    <DataTable
      table-id="model-releases"
      label="Model Releases"
      search-placeholder="Search model or Provider"
      :columns="columns"
      :rows="gapPage?.items ?? []"
      :row-count="gapPage?.total ?? 0"
      :get-row-id="(model) => `${model.providerSlug}/${model.upstreamModelId}`"
      :is-loading="isLoading"
      :error="loadError"
      :refresh="refresh"
    >
      <template #controls>
        <AppSelect
          :model-value="statusFilter"
          :options="CATALOG_GAP_STATUS_OPTIONS"
          label="Filter by Catalog status"
          @update:model-value="pickStatus"
        />
      </template>
      <template #cell-model="{ row: model }">
        <div class="table-entity">
          <ProviderLogo
            :logo="providerBySlug.get(model.providerSlug)?.logo ?? null"
            :name="model.providerName"
            :base-url="mainBaseUrl(providerBySlug.get(model.providerSlug)?.endpoints ?? [])"
          />
          <span
            ><strong>{{ model.name }}</strong><br /><code>{{ model.upstreamModelId }}</code></span
          >
        </div>
      </template>
      <template #cell-provider="{ row: model }">{{ model.providerName }}</template>
      <template #cell-releaseDate="{ row: model }">
        <span class="tabular">{{ model.releaseDate ?? '—' }}</span>
      </template>
      <template #cell-status="{ row: model }">
        <span
          class="status-badge"
          :class="model.held ? 'status-badge--good' : 'status-badge--warn'"
          >{{ statusLabel(model) }}</span
        >
      </template>
      <template #empty>
        <EmptyState :icon="CloudOff">
          <strong v-if="gapPage?.checkedAt == null"
            >Couldn't reach models.dev to check for new models.</strong
          >
          <strong v-else>No models listed for the shipped Providers.</strong>
        </EmptyState>
      </template>
    </DataTable>
  </div>
</template>
