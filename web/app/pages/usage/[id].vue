<script setup lang="ts">
import { ArrowLeft, CloudOff, DatabaseZap, Unplug } from '@lucide/vue';
import type { ModelChoice } from '~/lib/api-keys';
import { ERROR_ORIGIN_LABELS } from '~/lib/errorOrigins';
import { isNotFound } from '~/lib/errors';
import { SERVICE_TIER_LABELS } from '~/lib/parameterPolicy';
import { recordedModelLabelOf } from '~/lib/routing';
import {
  differingServedModelName,
  EFFORT_REASON_LABELS,
  FINISH_REASON_LABELS,
  formatCost,
  formatCount,
  formatDuration,
  playgroundUserLabel,
  USAGE_STATUS_BADGES,
  USAGE_STATUS_LABELS,
  type UsageLogDetail,
  usageStatusOf,
} from '~/lib/usage';
import { isPageAt } from '~/lib/navigation';

const { link: workspacePath, headers } = useHistoricalRecord();

const {
  data: usageLog,
  error: loadError,
  refresh,
} = useDashboardApi<UsageLogDetail>(`/usage/${String(useRoute().params.id)}`, { headers });
useMissingResource(() => isNotFound(loadError.value), 'Usage Log');
const { data: modelChoices } = useDashboardApi<ModelChoice[]>('/api-keys/model-choices');
const modelHeading = computed(() => {
  if (!usageLog.value) return null;
  const modelChoiceById = new Map((modelChoices.value ?? []).map((model) => [model.id, model]));
  return recordedModelLabelOf(usageLog.value, modelChoiceById, 'No Model');
});

useHead({ title: 'Usage Log' });

const backTo = computed(() => {
  const listPath = workspacePath('/usage');
  const previous: unknown = window.history.state?.back;
  return typeof previous === 'string' &&
    (isPageAt(previous, listPath) || isPageAt(previous, '/usage'))
    ? previous
    : listPath;
});

const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

const description = computed(() =>
  usageLog.value
    ? `Requested ${timeFormat.format(new Date(usageLog.value.createdAt))}.`
    : 'One client request and the Attempts the gateway made for it.',
);

const status = computed(() => (usageLog.value ? usageStatusOf(usageLog.value) : null));

const apiKeyLabel = computed(() => {
  const log = usageLog.value;
  if (!log) return '—';
  if (log.isQuotaWarmUp) return 'Quota Warm-up';
  if (log.isPlayground) return 'Playground';
  return log.apiKeyName ?? (log.apiKeyId ? 'Deleted API Key' : '—');
});

interface Fact {
  label: string;
  value: string;
  note?: string | null;
  isNumeric?: boolean;
  isStacked?: boolean;
}

interface FactGroup {
  id: string;
  title: string;
  facts: Fact[];
  warning?: string;
}

function routingFacts(log: UsageLogDetail): Fact[] {
  return [
    {
      label: 'Upstream Model',
      value: log.upstreamModelName ?? '—',
      note: differingServedModelName(log),
    },
    { label: 'Provider', value: log.providerName ?? log.providerSlug ?? '—' },
    { label: 'Provider Account', value: log.providerAccountName ?? '—' },
    { label: 'Upstream Protocol', value: log.upstreamProtocol ?? '—' },
    { label: 'Tier', value: log.serviceTier ? SERVICE_TIER_LABELS[log.serviceTier] : 'Default' },
    ...(log.modelAllowanceId
      ? [
          {
            label: 'Model Allowance',
            value: log.modelAllowanceLabel ?? 'Unnamed Model Allowance',
          },
          {
            label: 'Model Allowance id',
            value: log.modelAllowanceId,
            isNumeric: true,
            isStacked: true,
          },
        ]
      : []),
  ];
}

function tokenFacts(log: UsageLogDetail): Fact[] {
  return [
    { label: 'Input', value: formatCount(log.inputTokens), isNumeric: true },
    { label: 'Output', value: formatCount(log.outputTokens), isNumeric: true },
    { label: 'Reasoning', value: formatCount(log.reasoningTokens), isNumeric: true },
    { label: 'Cache read', value: formatCount(log.cacheReadTokens), isNumeric: true },
    { label: 'Cache write', value: formatCount(log.cacheWriteTokens), isNumeric: true },
    {
      label: 'Cost',
      value: formatCost(log.cost),
      note: log.pricingWindowName,
      isNumeric: true,
    },
  ];
}

function timingFacts(log: UsageLogDetail): Fact[] {
  const facts: Fact[] = [
    {
      label: 'Time to First Token',
      value: formatDuration(log.timeToFirstTokenMs),
      isNumeric: true,
    },
    { label: 'Duration', value: formatDuration(log.durationMs), isNumeric: true },
  ];
  if (log.slotWaitMs > 0) {
    facts.push({ label: 'Slot wait', value: formatDuration(log.slotWaitMs), isNumeric: true });
  }
  facts.push({ label: 'Streamed', value: log.isStreamed ? 'Yes' : 'No' });
  if (log.isStreamed && log.reasoningTokens) {
    facts.push({ label: 'Reasoning streamed', value: log.isReasoningStreamed ? 'Yes' : 'No' });
  }
  if (log.finishReason) {
    facts.push({ label: 'Finish Reason', value: FINISH_REASON_LABELS[log.finishReason] });
  }
  if (log.maxOutputTokens !== null) {
    facts.push({
      label: 'Max output tokens',
      value: formatCount(log.maxOutputTokens),
      isNumeric: true,
    });
  }
  if (log.requestedReasoningEffort || log.reasoningEffortReason) {
    facts.push(
      { label: 'Requested effort', value: log.requestedReasoningEffort ?? 'Omitted' },
      {
        label: 'Effort sent upstream',
        value: log.reasoningEffort ?? 'Omitted',
        note: log.reasoningEffortReason ? EFFORT_REASON_LABELS[log.reasoningEffortReason] : null,
      },
    );
  } else if (log.reasoningEffort) {
    facts.push({ label: 'Reasoning effort', value: log.reasoningEffort });
  }
  if (log.thinkingBudgetTokens !== null) {
    facts.push({
      label: 'Thinking budget',
      value: `${formatCount(log.thinkingBudgetTokens)} tokens`,
      isNumeric: true,
    });
  }
  if (log.toolCount > 0) {
    facts.push({ label: 'Tools', value: formatCount(log.toolCount), isNumeric: true });
    facts.push({ label: 'Tool calls', value: formatCount(log.toolCallCount), isNumeric: true });
  }
  if (log.imageCount !== null) {
    facts.push({ label: 'Images', value: formatCount(log.imageCount), isNumeric: true });
  }
  return facts;
}

function clientFacts(log: UsageLogDetail): Fact[] {
  const facts: Fact[] = [];
  if (log.isPlayground) facts.push({ label: 'User', value: playgroundUserLabel(log) });
  if (log.integrationId) {
    facts.push({ label: 'Integration', value: log.integrationName ?? '—' });
    facts.push({ label: 'Customer', value: log.customerId ?? '—' });
  }
  facts.push(
    { label: 'IP', value: log.clientIp ?? '—', isNumeric: true },
    { label: 'User-Agent', value: log.userAgent ?? '—', isStacked: log.userAgent !== null },
    { label: 'Usage Log id', value: log.id, isNumeric: true, isStacked: true },
  );
  return facts;
}

const factGroups = computed<FactGroup[]>(() => {
  const log = usageLog.value;
  if (!log) return [];
  return [
    { id: 'routing', title: 'Routing', facts: routingFacts(log) },
    {
      id: 'tokens',
      title: 'Tokens & cost',
      facts: tokenFacts(log),
      warning: log.isIncomplete
        ? "Incomplete usage: the Provider didn't report every priced token count."
        : undefined,
    },
    { id: 'timing', title: 'Timing & response', facts: timingFacts(log) },
    { id: 'client', title: 'Client', facts: clientFacts(log) },
  ];
});
</script>

<template>
  <div class="page-view">
    <NuxtLink class="back-link" :to="backTo"><ArrowLeft :size="13" /> Usage</NuxtLink>

    <EmptyState v-if="loadError" class="panel" :icon="CloudOff" tone="error">
      <strong>Couldn't load this Usage Log.</strong
      ><button class="button data-table__retry" type="button" @click="refresh()">Retry</button>
    </EmptyState>

    <template v-else>
      <PageHeading title="Usage Log" :description="description" />

      <section v-if="!usageLog || !status" class="panel loading-panel" aria-busy="true">
        <AppSpinner />
      </section>

      <template v-else>
        <section class="panel usage-log">
          <header class="usage-log__head">
            <div class="usage-log__title">
              <h2>{{ modelHeading?.label }}</h2>
              <code v-if="modelHeading?.note" class="cell-note">{{ modelHeading.note }}</code>
              <p>{{ apiKeyLabel }} · {{ usageLog.clientProtocol }}</p>
            </div>
            <p class="usage-log__outcome">
              <span class="usage-log__outcome-label">Client got</span>
              <span :class="['status-badge', USAGE_STATUS_BADGES[status]]"
                >{{ USAGE_STATUS_LABELS[status] }} ·
                {{ usageLog.errorCode ?? usageLog.httpStatus }}</span
              ><span v-if="usageLog.isServedFromResponseCache" class="status-badge"
                >Response Cache</span
              >
            </p>
          </header>

          <p v-if="usageLog.errorOrigin" class="capture-cause usage-log__cause">
            <span class="capture-cause__label">Error Origin</span>
            <span class="usage-log__cause-text"
              >{{ ERROR_ORIGIN_LABELS[usageLog.errorOrigin] }}
              <NuxtLink
                v-if="status === 'failed'"
                class="capture-link"
                :to="workspacePath(`/error-captures?usageLogId=${usageLog.id}`)"
                >Captures of this request</NuxtLink
              ></span
            >
          </p>

          <div class="usage-log__groups">
            <section
              v-for="group in factGroups"
              :key="group.id"
              class="usage-log__group"
              :aria-labelledby="`usage-log-${group.id}`"
            >
              <h3 :id="`usage-log-${group.id}`">{{ group.title }}</h3>
              <dl>
                <div
                  v-for="fact in group.facts"
                  :key="fact.label"
                  :class="['usage-log__fact', { 'usage-log__fact--stacked': fact.isStacked }]"
                >
                  <dt>{{ fact.label }}</dt>
                  <dd :class="{ tabular: fact.isNumeric }">
                    {{ fact.value }}
                    <span v-if="fact.note" class="usage-log__fact-note">{{ fact.note }}</span>
                  </dd>
                </div>
              </dl>
              <p v-if="group.warning" class="usage-log__warning">{{ group.warning }}</p>
            </section>
          </div>
        </section>

        <section class="panel table-panel">
          <div class="panel-heading">
            <div>
              <h2>Attempts</h2>
              <p>
                Each try against a Provider Account, in order. A failed one falls back to the next.
              </p>
            </div>
          </div>
          <UsageAttemptsTable v-if="usageLog.attempts.length > 0" :attempts="usageLog.attempts" />
          <EmptyState v-else-if="usageLog.isServedFromResponseCache" :icon="DatabaseZap">
            <strong>Served from the Response Cache.</strong
            ><span
              >The answer was already kept for this API Key, so no Provider Account was tried.</span
            >
          </EmptyState>
          <EmptyState v-else :icon="Unplug">
            <strong>No Attempts.</strong>
          </EmptyState>
        </section>
      </template>
    </template>
  </div>
</template>
