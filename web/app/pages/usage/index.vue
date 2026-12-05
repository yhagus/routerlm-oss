<script setup lang="ts">
import { Check, Eye, SearchX, X } from '@lucide/vue';
import { useDocumentVisibility, useIntervalFn, useLocalStorage } from '@vueuse/core';
import { computed, nextTick, ref, watch } from 'vue';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { type ApiKeySummary, type ModelChoice, modelAllowanceName } from '~/lib/api-keys';
import {
  creditCostTextOf,
  differingServedModelName,
  formatCost,
  formatCount,
  formatDuration,
  formatOutputSpeed,
  hasErrorCaptures,
  isServedFromResponseCacheParam,
  isTimeRange,
  OUTPUT_SPEED_HINT,
  RESPONSE_CACHE_CHOICE_LABELS,
  RESPONSE_CACHE_CHOICES,
  type ResponseCacheChoice,
  TIME_RANGES,
  type TimeRange,
  timeRangeStart,
  type UsageLogPage,
  type UsageLogSummary,
  USAGE_STATUS_BADGES,
  USAGE_STATUS_LABELS,
  usageStatusOf,
  type UsageSummary,
  USAGE_STATUSES,
} from '~/lib/usage';
import {
  type ActiveFilter,
  choiceFilterTokens,
  listFilterTokens,
  textFilterTokens,
} from '~/lib/activeFilters';
import { percent } from '~/lib/chart';
import { actionsColumn, DATA_TABLE_PAGE_SIZE, type DataTableColumn } from '~/lib/dataTable';
import { formatLogTime } from '~/lib/dateFormats';
import { ERROR_ORIGIN_LABELS, ERROR_ORIGINS } from '~/lib/errorOrigins';
import { SERVICE_TIER_LABELS, SERVICE_TIERS } from '~/lib/parameterPolicy';
import { isApiKeyChoice, isUuid, listParam, missingOptions, PLAYGROUND } from '~/lib/queryFilters';
import { type ModelLabel, modelOptionOf, recordedModelLabelOf } from '~/lib/routing';

useHead({ title: 'Usage' });

const timeRange = useQueryParam<TimeRange>('range', { default: '24h', isValid: isTimeRange });
const modelFilter = useQueryList('model', { isValid: isUuid });
const apiKeyFilter = useQueryList('key', { isValid: isApiKeyChoice, order: [PLAYGROUND] });
const modelAllowanceFilter = useQueryList('modelAllowance', { isValid: isUuid });
const statusFilter = useQueryList('status', {
  isValid: oneOf(USAGE_STATUSES),
  order: USAGE_STATUSES,
});
const errorOriginFilter = useQueryList('errorOrigin', {
  isValid: oneOf(ERROR_ORIGINS),
  order: ERROR_ORIGINS,
});
const serviceTierFilter = useQueryList('serviceTier', {
  isValid: oneOf(SERVICE_TIERS),
  order: SERVICE_TIERS,
});
const responseCacheFilter = useQueryParam<ResponseCacheChoice | ''>('responseCache', {
  default: '',
  isValid: oneOf(['', ...RESPONSE_CACHE_CHOICES]),
});
const {
  integrationFilter,
  customerFilter,
  integrationOptions,
  ownerFilterTokens,
  clearOwnerFilters,
} = useOwnerFilters(() => usagePage.value?.items ?? []);
const servedModelFilter = useQueryParam('servedModel', { default: '', isValid: anyText });
const search = useQuerySearch();
const page = useQueryPage();
const from = ref(timeRangeStart(timeRange.value, Date.now()));

function refreshTimeRange(): void {
  from.value = timeRangeStart(timeRange.value, Date.now());
}

function pickTimeRange(value: string): void {
  if (isTimeRange(value)) timeRange.value = value;
}

function clearFilters(): void {
  modelFilter.value = [];
  apiKeyFilter.value = [];
  modelAllowanceFilter.value = [];
  statusFilter.value = [];
  errorOriginFilter.value = [];
  serviceTierFilter.value = [];
  responseCacheFilter.value = '';
  servedModelFilter.value = '';
  clearOwnerFilters();
}

watch(timeRange, () => {
  refreshTimeRange();
  page.value = 1;
});

const { data: modelChoices } = useDashboardApi<ModelChoice[]>('/api-keys/model-choices');
const { data: apiKeys } = useDashboardApi<ApiKeySummary[]>('/api-keys');
const modelChoiceById = computed(
  () => new Map((modelChoices.value ?? []).map((model) => [model.id, model])),
);

function modelCellOf(log: UsageLogSummary): ModelLabel {
  return recordedModelLabelOf(log, modelChoiceById.value, '—');
}

function isPositiveCount(count: number | null): count is number {
  return count !== null && count > 0;
}

function totalInputTokensOf(log: UsageLogSummary): number {
  return (log.inputTokens ?? 0) + (log.cacheReadTokens ?? 0) + (log.cacheWriteTokens ?? 0);
}

function sharePercent(share: number): string {
  const formatted = percent(share, 2);
  return formatted === '0.00%' && share > 0 ? '<0.01%' : formatted;
}

function cacheNoteOf(log: UsageLogSummary): string | null {
  if (!isPositiveCount(log.cacheReadTokens) && !isPositiveCount(log.cacheWriteTokens)) return null;
  const cacheReadTokens = log.cacheReadTokens ?? 0;
  const totalInput = totalInputTokensOf(log);
  const cached = `${formatCount(cacheReadTokens)} (${sharePercent(cacheReadTokens / totalInput)})`;
  if (!isPositiveCount(log.cacheWriteTokens)) return cached;
  return `${cached} · ${formatCount(log.cacheWriteTokens)} written`;
}

function reasoningNoteOf(log: UsageLogSummary): string | null {
  if (!isPositiveCount(log.reasoningTokens)) return null;
  const reasoning = formatCount(log.reasoningTokens);
  if (!isPositiveCount(log.outputTokens)) return reasoning;
  return `${reasoning} (${sharePercent(log.reasoningTokens / log.outputTokens)})`;
}

const timeRangeOptions = Object.entries(TIME_RANGES).map(([value, { label }]) => ({
  value,
  label,
}));
const modelOptions = computed(() => {
  const known = (modelChoices.value ?? []).map(modelOptionOf);
  return [...known, ...missingOptions(modelFilter.value, known)];
});
const apiKeyOptions = computed(() => {
  const known = [
    { value: PLAYGROUND, label: 'Playground' },
    ...(apiKeys.value ?? []).map((apiKey) => ({ value: apiKey.id, label: apiKey.name })),
  ];
  return [...known, ...missingOptions(apiKeyFilter.value, known)];
});
const modelAllowanceOptions = computed(() => {
  const known = (apiKeys.value ?? []).flatMap((apiKey) =>
    apiKey.modelAllowances.map((allowance) => ({
      value: allowance.id,
      label: `${modelAllowanceName(allowance)} · ${apiKey.name}`,
    })),
  );
  return [...known, ...missingOptions(modelAllowanceFilter.value, known)];
});
const statusOptions = USAGE_STATUSES.map((value) => ({ value, label: USAGE_STATUS_LABELS[value] }));
const errorOriginOptions = ERROR_ORIGINS.map((value) => ({
  value,
  label: ERROR_ORIGIN_LABELS[value],
}));
const serviceTierOptions = SERVICE_TIERS.map((value) => ({
  value,
  label: SERVICE_TIER_LABELS[value],
}));

const responseCacheOptions = RESPONSE_CACHE_CHOICES.map((value) => ({
  value,
  label: RESPONSE_CACHE_CHOICE_LABELS[value],
}));

const activeFilters = computed<ActiveFilter[]>(() => [
  ...listFilterTokens('Model', modelFilter, modelOptions.value),
  ...listFilterTokens('API Key', apiKeyFilter, apiKeyOptions.value),
  ...listFilterTokens('Model Allowance', modelAllowanceFilter, modelAllowanceOptions.value),
  ...listFilterTokens('Status', statusFilter, statusOptions),
  ...listFilterTokens('Error Origin', errorOriginFilter, errorOriginOptions),
  ...listFilterTokens('Tier', serviceTierFilter, serviceTierOptions),
  ...choiceFilterTokens('Response Cache', responseCacheFilter, responseCacheOptions),
  ...textFilterTokens('Served Model', servedModelFilter),
  ...ownerFilterTokens.value,
]);

const filterQuery = computed(() => ({
  from: from.value,
  modelId: listParam(modelFilter.value),
  apiKeyId: listParam(apiKeyFilter.value.filter((value) => value !== PLAYGROUND)),
  modelAllowanceId: listParam(modelAllowanceFilter.value),
  isPlayground: apiKeyFilter.value.includes(PLAYGROUND) ? true : undefined,
  status: listParam(statusFilter.value),
  errorOrigin: listParam(errorOriginFilter.value),
  serviceTier: listParam(serviceTierFilter.value),
  isServedFromResponseCache: isServedFromResponseCacheParam(responseCacheFilter.value),
  integrationId: listParam(integrationFilter.value),
  customerId: customerFilter.value || undefined,
  servedModelName: servedModelFilter.value || undefined,
  q: search.value.trim() || undefined,
}));

const {
  data: usagePage,
  error: loadError,
  status: usagePageStatus,
  refresh: refreshLogs,
} = useDashboardApi<UsageLogPage>('/usage', {
  query: computed(() => ({
    ...filterQuery.value,
    page: page.value,
    pageSize: DATA_TABLE_PAGE_SIZE,
  })),
});
const {
  data: summary,
  status: summaryStatus,
  refresh: refreshSummary,
} = useDashboardApi<UsageSummary>('/usage/totals', { query: filterQuery });

const DEFAULT_HIDDEN_COLUMNS = ['apiKey', 'upstreamModel', 'customer', 'serviceTier', 'attempts'];
const DEFAULT_AUTO_REFRESH_SECONDS = 5;
const AUTO_REFRESH_SECONDS = [DEFAULT_AUTO_REFRESH_SECONDS, 10, 30, 60];
const autoRefreshIntervalOptions = AUTO_REFRESH_SECONDS.map((seconds) => ({
  value: String(seconds),
  label: `${seconds}s`,
}));
const isAutoRefreshOn = useLocalStorage('routerlm:usage:auto-refresh', true);
const autoRefreshSeconds = useLocalStorage(
  'routerlm:usage:auto-refresh-seconds',
  String(DEFAULT_AUTO_REFRESH_SECONDS),
);
const autoRefreshIntervalMs = computed(() => {
  const seconds = Number(autoRefreshSeconds.value);
  return (AUTO_REFRESH_SECONDS.includes(seconds) ? seconds : DEFAULT_AUTO_REFRESH_SECONDS) * 1000;
});

async function refresh(): Promise<void> {
  refreshTimeRange();
  await nextTick();
  await Promise.all([refreshLogs({ dedupe: 'defer' }), refreshSummary({ dedupe: 'defer' })]);
}

const documentVisibility = useDocumentVisibility();
const { pause: pauseAutoRefresh, resume: resumeAutoRefresh } = useIntervalFn(
  () => {
    if (usagePageStatus.value !== 'pending') void refresh();
  },
  autoRefreshIntervalMs,
  { immediate: false },
);
watch(
  [isAutoRefreshOn, documentVisibility],
  ([isOn, visibility], previous) => {
    if (!isOn || visibility !== 'visible') {
      pauseAutoRefresh();
      return;
    }
    if (previous && previous[1] !== 'visible') void refresh();
    resumeAutoRefresh();
  },
  { immediate: true },
);

const isLoadingLogs = computed(() => usagePageStatus.value === 'pending' && !usagePage.value);

const columns: DataTableColumn<UsageLogSummary>[] = [
  { id: 'time', header: 'Time', enableHiding: false },
  { id: 'model', header: 'Model' },
  { id: 'apiKey', header: 'API Key' },
  { id: 'upstreamModel', header: 'Upstream Model' },
  { id: 'provider', header: 'Provider' },
  { id: 'customer', header: 'Customer' },
  { id: 'status', header: 'Status' },
  { id: 'serviceTier', header: 'Tier' },
  { id: 'inputTokens', header: 'Input' },
  { id: 'outputTokens', header: 'Output' },
  { id: 'cost', header: 'Cost' },
  { id: 'stream', header: 'Stream' },
  { id: 'outputSpeed', header: 'TPS' },
  { id: 'timeToFirstToken', header: 'TTFT' },
  { id: 'duration', header: 'Duration' },
  { id: 'attempts', header: 'Attempts' },
  actionsColumn(),
];

const CENTERED_COLUMNS = new Set([
  'status',
  'serviceTier',
  'inputTokens',
  'outputTokens',
  'cost',
  'stream',
  'outputSpeed',
  'timeToFirstToken',
  'duration',
  'attempts',
]);

function columnClass(columnId: string): Record<string, boolean> {
  return { 'cell-center': CENTERED_COLUMNS.has(columnId) };
}
</script>

<template>
  <div class="page-view">
    <PageHeading
      title="Usage"
      description="One Usage Log per client request: tokens, Cost, latency and outcome."
    />

    <UsageSummaryBand :summary="summary" :is-loading="summaryStatus === 'pending'" />

    <DataTable
      table-id="usage"
      label="Usage Logs"
      search-placeholder="Search model, key, error, ID, user-agent or IP"
      :columns="columns"
      :default-hidden-columns="DEFAULT_HIDDEN_COLUMNS"
      :rows="usagePage?.items ?? []"
      :row-count="usagePage?.total ?? 0"
      :get-row-id="(log) => log.id"
      :column-class="columnClass"
      :is-loading="isLoadingLogs"
      :error="loadError"
      :refresh="refresh"
      :filters="activeFilters"
      @clear-filters="clearFilters"
    >
      <template #controls>
        <AppSelect
          :model-value="timeRange"
          :options="timeRangeOptions"
          label="Time range"
          @update:model-value="pickTimeRange"
        />
      </template>
      <template #tools-end>
        <AutoRefreshControl
          v-model:enabled="isAutoRefreshOn"
          v-model:interval="autoRefreshSeconds"
          :interval-options="autoRefreshIntervalOptions"
        />
      </template>
      <template #filters>
        <div class="data-table-filter">
          <span class="data-table-filter__label" aria-hidden="true">Model</span>
          <AppMultiSelect
            v-model="modelFilter"
            :options="modelOptions"
            label="Filter by Model"
            placeholder="All Models"
            noun="Models"
          />
        </div>
        <div class="data-table-filter">
          <span class="data-table-filter__label" aria-hidden="true">API Key</span>
          <AppMultiSelect
            v-model="apiKeyFilter"
            :options="apiKeyOptions"
            label="Filter by API Key"
            placeholder="All API Keys"
            noun="API Keys"
          />
        </div>
        <div class="data-table-filter">
          <span class="data-table-filter__label" aria-hidden="true">Model Allowance</span>
          <AppMultiSelect
            v-model="modelAllowanceFilter"
            :options="modelAllowanceOptions"
            label="Filter by Model Allowance"
            placeholder="Any Model Allowance"
            noun="Model Allowances"
          />
        </div>
        <div class="data-table-filter">
          <span class="data-table-filter__label" aria-hidden="true">Status</span>
          <AppMultiSelect
            v-model="statusFilter"
            :options="statusOptions"
            label="Filter by status"
            placeholder="Any status"
            noun="statuses"
          />
        </div>
        <div class="data-table-filter">
          <span class="data-table-filter__label" aria-hidden="true">Error Origin</span>
          <AppMultiSelect
            v-model="errorOriginFilter"
            :options="errorOriginOptions"
            label="Filter by Error Origin"
            placeholder="Any origin"
            noun="origins"
          />
        </div>
        <div class="data-table-filter">
          <span class="data-table-filter__label" aria-hidden="true">Tier</span>
          <AppMultiSelect
            v-model="serviceTierFilter"
            :options="serviceTierOptions"
            label="Filter by Service Tier"
            placeholder="Any tier"
            noun="tiers"
          />
        </div>
        <div class="data-table-filter">
          <span class="data-table-filter__label" aria-hidden="true">Response Cache</span>
          <AppSelect
            v-model="responseCacheFilter"
            :options="[{ value: '', label: 'Any source' }, ...responseCacheOptions]"
            label="Filter by Response Cache"
          />
        </div>
        <TextFilterField
          v-model="servedModelFilter"
          label="Served Model"
          placeholder="Any Served Model"
        />
        <OwnerFilterFields
          v-model:integration-ids="integrationFilter"
          v-model:customer-id="customerFilter"
          :integration-options="integrationOptions"
        />
      </template>
      <template #cell-time="{ row: log }">
        <span class="tabular">{{ formatLogTime(new Date(log.createdAt)) }}</span>
      </template>
      <template #cell-model="{ row: log }">
        <TooltipProvider v-if="modelCellOf(log).note" :delay-duration="100">
          <Tooltip>
            <TooltipTrigger as-child>
              <span tabindex="0">{{ modelCellOf(log).label }}</span>
            </TooltipTrigger>
            <TooltipContent><code>{{ modelCellOf(log).note }}</code></TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <template v-else>{{ modelCellOf(log).label }}</template>
      </template>
      <template #cell-apiKey="{ row: log }">
        <template v-if="log.isPlayground">Playground</template>
        <template v-else>{{ log.apiKeyName ?? (log.apiKeyId ? 'Deleted API Key' : '—') }}</template>
      </template>
      <template #cell-upstreamModel="{ row: log }">
        <TooltipProvider v-if="differingServedModelName(log)" :delay-duration="100">
          <Tooltip>
            <TooltipTrigger as-child>
              <span class="cell-truncate cell-truncate--narrow" tabindex="0">{{
                log.upstreamModelName ?? '—'
              }}</span>
            </TooltipTrigger>
            <TooltipContent>Served model: {{ differingServedModelName(log) }}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <span
          v-else
          class="cell-truncate cell-truncate--narrow"
          :title="log.upstreamModelName ?? undefined"
        >
          {{ log.upstreamModelName ?? '—' }}
        </span>
      </template>
      <template #cell-provider="{ row: log }">
        <TooltipProvider v-if="log.providerAccountName" :delay-duration="100">
          <Tooltip>
            <TooltipTrigger as-child>
              <span tabindex="0">{{ log.providerName ?? log.providerSlug ?? '—' }}</span>
            </TooltipTrigger>
            <TooltipContent>Account: {{ log.providerAccountName }}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <template v-else>{{ log.providerName ?? log.providerSlug ?? '—' }}</template>
      </template>
      <template #cell-customer="{ row: log }">
        {{ log.customerId ?? '—' }}
        <span v-if="log.integrationName" class="cell-note">{{ log.integrationName }}</span>
      </template>
      <template #cell-status="{ row: log }">
        <span
          class="status-badge"
          :class="USAGE_STATUS_BADGES[usageStatusOf(log)]"
          :title="USAGE_STATUS_LABELS[usageStatusOf(log)]"
        >
          {{ log.errorCode ?? log.httpStatus }}
        </span>
      </template>
      <template #cell-serviceTier="{ row: log }">
        {{ log.serviceTier ? SERVICE_TIER_LABELS[log.serviceTier] : 'Default' }}
      </template>
      <template #cell-inputTokens="{ row: log }">
        <span class="tabular" title="Uncached input tokens">{{
          formatCount(log.inputTokens)
        }}</span>
        <span v-if="cacheNoteOf(log)" class="cell-note tabular" title="Cached input tokens">
          {{ cacheNoteOf(log) }}
        </span>
      </template>
      <template #cell-outputTokens="{ row: log }">
        <span class="tabular">{{ formatCount(log.outputTokens) }}</span>
        <span v-if="reasoningNoteOf(log)" class="cell-note tabular" title="Reasoning tokens">
          {{ reasoningNoteOf(log) }}
        </span>
      </template>
      <template #cell-cost="{ row: log }">
        <TooltipProvider v-if="creditCostTextOf(log.metadata)" :delay-duration="100">
          <Tooltip>
            <TooltipTrigger as-child>
              <span class="tabular" tabindex="0">{{ formatCost(log.cost) }}</span>
            </TooltipTrigger>
            <TooltipContent>{{ creditCostTextOf(log.metadata) }}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <span v-else class="tabular">{{ formatCost(log.cost) }}</span>
      </template>
      <template #cell-stream="{ row: log }">
        <Check v-if="log.isStreamed" :size="15" aria-label="Streamed" />
        <X v-else :size="15" aria-label="Not streamed" />
      </template>
      <template #cell-outputSpeed="{ row: log }">
        <span class="tabular" :title="OUTPUT_SPEED_HINT">{{
          formatOutputSpeed(log.outputSpeed)
        }}</span>
      </template>
      <template #cell-timeToFirstToken="{ row: log }">
        <span class="tabular">{{ formatDuration(log.timeToFirstTokenMs) }}</span>
      </template>
      <template #cell-duration="{ row: log }">
        <span class="tabular">{{ formatDuration(log.durationMs) }}</span>
      </template>
      <template #cell-attempts="{ row: log }">
        <span class="tabular">{{ log.attemptCount }}</span>
      </template>
      <template #cell-actions="{ row: log }">
        <NuxtLink
          class="icon-button"
          :to="`/usage/${log.id}`"
          aria-label="View request"
          title="View"
        >
          <Eye :size="15" aria-hidden="true" />
        </NuxtLink>
      </template>
      <template #empty>
        <EmptyState :icon="SearchX">
          <strong>No requests in this time range.</strong>
        </EmptyState>
      </template>
    </DataTable>
  </div>
</template>
