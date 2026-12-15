<script setup lang="ts">
import { ArrowLeft, CloudOff, Unplug } from '@lucide/vue';
import { isNotFound } from '~/lib/errors';

import {
  attemptOutcomeLabel,
  clientOutcome,
  type ErrorCaptureDetail,
  failedHopLabel,
  upstreamErrorMessage,
} from '~/lib/errorCaptures';
import { isPageAt } from '~/lib/navigation';

const { link: workspacePath, headers } = useHistoricalRecord();

const {
  data: capture,
  error: loadError,
  refresh,
} = useDashboardApi<ErrorCaptureDetail>(`/error-captures/${String(useRoute().params.id)}`, {
  headers,
});
useMissingResource(() => isNotFound(loadError.value), 'Error Capture');

useHead({ title: 'Error Capture' });

const backTo = computed(() => {
  const listPath = workspacePath('/error-captures');
  const previous: unknown = window.history.state?.back;
  return typeof previous === 'string' &&
    (isPageAt(previous, listPath) || isPageAt(previous, '/error-captures'))
    ? previous
    : listPath;
});

const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

const NOTICE = 'Credentials are redacted; bodies over 256 KB are truncated.';
const description = computed(() =>
  capture.value
    ? `Captured ${timeFormat.format(new Date(capture.value.createdAt))}. ${NOTICE}`
    : NOTICE,
);
const cause = computed(() => upstreamErrorMessage(capture.value?.responseBody ?? null));
const attemptHop = computed(() =>
  capture.value?.failedHop.kind === 'gateway-to-provider-account' ? capture.value.failedHop : null,
);

interface Fact {
  label: string;
  value: string;
  isNumeric?: boolean;
  isStacked?: boolean;
}

interface FactGroup {
  id: string;
  title: string;
  facts: Fact[];
}

const factGroups = computed<FactGroup[]>(() => {
  const summary = capture.value;
  if (!summary) return [];
  const routing: Fact[] = [
    { label: 'Model', value: summary.modelName ?? '—' },
    { label: 'Protocol', value: summary.clientProtocol },
    { label: 'Upstream Protocol', value: summary.upstreamProtocol ?? '—' },
  ];
  if (attemptHop.value) {
    routing.push({
      label: 'Provider request id',
      value: attemptHop.value.upstreamRequestId ?? '—',
      isNumeric: true,
    });
  }
  const keyLabel = summary.isPlayground ? 'Playground' : (summary.apiKeyName ?? '—');
  const client: Fact[] = [
    {
      label: 'API Key',
      value: summary.isQuotaWarmUp ? 'Quota Warm-up' : keyLabel,
    },
  ];
  if (summary.integrationId) {
    client.push(
      { label: 'Integration', value: summary.integrationName ?? '—' },
      { label: 'Customer', value: summary.customerId ?? '—' },
    );
  }
  client.push(
    { label: 'User-Agent', value: summary.userAgent ?? '—', isStacked: summary.userAgent !== null },
    { label: 'IP', value: summary.clientIp ?? '—', isNumeric: true },
  );
  return [
    { id: 'routing', title: 'Routing', facts: routing },
    { id: 'client', title: 'Client', facts: client },
  ];
});
</script>

<template>
  <div class="page-view">
    <NuxtLink class="back-link" :to="backTo"><ArrowLeft :size="13" /> Error Captures</NuxtLink>

    <EmptyState v-if="loadError" class="panel" :icon="CloudOff" tone="error">
      <strong>Couldn't load this Error Capture.</strong
      ><button class="button data-table__retry" type="button" @click="refresh()">Retry</button>
    </EmptyState>

    <template v-else>
      <PageHeading title="Error Capture" :description="description" />

      <section v-if="!capture" class="panel loading-panel" aria-busy="true">
        <AppSpinner />
      </section>

      <template v-else>
        <section class="panel capture-summary">
          <header class="capture-summary__head">
            <div>
              <h2>Failed at: {{ failedHopLabel(capture.failedHop) }}</h2>
              <p v-if="attemptHop">
                The gateway's Attempt on this Provider Account failed:
                {{ attemptOutcomeLabel(attemptHop, 'Failed') }}.
              </p>
              <p v-else>The request failed at the gateway, before any Attempt failed.</p>
            </div>
            <p class="capture-outcome">
              <span class="capture-outcome__label">Client got</span>
              <span :class="['status-badge', clientOutcome(capture).badgeClass]">{{
                clientOutcome(capture).label
              }}</span>
            </p>
          </header>
          <p v-if="cause" class="capture-cause">
            <span class="capture-cause__label">Upstream said</span>
            <span class="capture-cause__text" :title="cause">{{ cause }}</span>
          </p>
          <div class="capture-facts">
            <section
              v-for="group in factGroups"
              :key="group.id"
              class="capture-facts__group"
              :aria-labelledby="`capture-facts-${group.id}`"
            >
              <h3 :id="`capture-facts-${group.id}`">{{ group.title }}</h3>
              <dl>
                <div
                  v-for="fact in group.facts"
                  :key="fact.label"
                  :class="['capture-fact', { 'capture-fact--stacked': fact.isStacked }]"
                >
                  <dt>{{ fact.label }}</dt>
                  <dd :class="{ tabular: fact.isNumeric }">{{ fact.value }}</dd>
                </div>
              </dl>
            </section>
          </div>
          <footer class="capture-links">
            <span class="capture-links__label">Usage Log</span>
            <NuxtLink class="capture-link" :to="workspacePath(`/usage/${capture.usageLogId}`)"
              >This request</NuxtLink
            >
            <span class="capture-links__dot" aria-hidden="true">·</span>
            <NuxtLink
              class="capture-link"
              :to="workspacePath(`/error-captures?usageLogId=${capture.usageLogId}`)"
              >Every capture of this request</NuxtLink
            >
          </footer>
        </section>

        <div class="capture-columns" :class="{ 'capture-columns--single': !attemptHop }">
          <ErrorCapturePane
            title="Client request"
            description="What the client sent to the gateway."
            :headers="capture.requestHeaders"
            :body="capture.requestBody"
          />
          <template v-if="attemptHop">
            <ErrorCapturePane
              v-if="capture.responseHeaders !== null"
              title="Upstream response"
              description="What the Provider answered this Attempt."
              :headers="capture.responseHeaders"
              :body="capture.responseBody ?? ''"
            />
            <section v-else class="panel capture-pane">
              <header class="capture-pane__head">
                <div class="capture-pane__title">
                  <h2>Upstream response</h2>
                  <p>What the Provider answered this Attempt.</p>
                </div>
              </header>
              <EmptyState :icon="Unplug">
                <strong>No response arrived.</strong
                ><span
                  >The Attempt timed out, lost its connection, or its stream was cut short.</span
                >
              </EmptyState>
            </section>
          </template>
        </div>
      </template>
    </template>
  </div>
</template>
