<script setup lang="ts">
import { CloudOff, RefreshCw } from '@lucide/vue';
import { isOverviewRange, OVERVIEW_RANGES, type OverviewRange } from '~/lib/overview';
import { timeRangeStart, type UsageSummary } from '~/lib/usage';

export type UsageTotalsFilter = { integrationId: string } | { modelId: string };

const props = defineProps<{ filter: UsageTotalsFilter }>();

const range = useQueryParam<OverviewRange>('range', { default: '7d', isValid: isOverviewRange });
const rangeOptions = Object.entries(OVERVIEW_RANGES).map(([value, label]) => ({ value, label }));

function pickRange(value: string): void {
  if (isOverviewRange(value)) range.value = value;
}

const from = ref(timeRangeStart(range.value, Date.now()));
watch(range, () => {
  from.value = timeRangeStart(range.value, Date.now());
});

const {
  data: summary,
  status,
  error: loadError,
  refresh: refreshSummary,
} = useDashboardApi<UsageSummary>('/usage/totals', {
  query: computed(() => ({ ...props.filter, from: from.value })),
});

const hasNoRequests = computed(() => summary.value?.requestCount === 0);

async function refresh(): Promise<void> {
  from.value = timeRangeStart(range.value, Date.now());
  await nextTick();
  await refreshSummary({ dedupe: 'defer' });
}
</script>

<template>
  <div class="usage-totals__bar">
    <slot name="heading" />
    <div class="usage-totals__tools">
      <AppSelect
        :model-value="range"
        :options="rangeOptions"
        label="Time range"
        @update:model-value="pickRange"
      />
      <button
        class="icon-action"
        type="button"
        aria-label="Refresh totals"
        title="Refresh"
        @click="refresh()"
      >
        <RefreshCw :size="15" />
      </button>
      <slot name="tools" :range="range" />
    </div>
  </div>
  <section v-if="loadError" class="panel">
    <EmptyState :icon="CloudOff" tone="error">
      <strong>Couldn't load the totals.</strong
      ><span>Check that the backend is running, then reload the page.</span>
    </EmptyState>
  </section>
  <p v-else-if="hasNoRequests" class="usage-totals__empty">No requests in this range yet.</p>
  <UsageSummaryBand v-else :summary="summary" :is-loading="status === 'pending'" />
</template>
