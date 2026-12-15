<script setup lang="ts">
import { CloudOff, Magnet, SearchX } from '@lucide/vue';
import { computed } from 'vue';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { type ActiveFilter, choiceFilterTokens } from '~/lib/activeFilters';
import {
  AFFINITIES_PATH,
  AFFINITY_STATE_BADGES,
  AFFINITY_STATE_LABELS,
  AFFINITY_STATES,
  type Affinity,
  affinityId,
  BROKEN_CACHE_HINT,
  type AffinityList,
  type AffinityState,
  conversationCountsByOwner,
  ownerSearchText,
} from '~/lib/affinities';
import { percent } from '~/lib/chart';
import type { DataTableColumn } from '~/lib/dataTable';
import { dateTimeFormat } from '~/lib/dateFormats';
import { type FilterOption, isUuid, missingOptions } from '~/lib/queryFilters';
import { mainBaseUrl } from '~/lib/upstream';
import { apiKeyLink, customerLabel, playgroundCallerLabel } from '~/lib/waitingRequests';

const users = useUserFilter('affinities');

const { apiKeys, providers, providerAccounts, error: choicesError } = useFilterChoices(users);
useHead({ title: 'Affinities' });

function isUuidOrNone(value: string): value is string {
  return value === '' || isUuid(value);
}

function isStateOrNone(value: string): value is AffinityState | '' {
  return value === '' || AFFINITY_STATES.some((state) => state === value);
}

const apiKeyFilter = useQueryParam('key', { default: '', isValid: isUuidOrNone });
const providerFilter = useQueryParam('provider', { default: '', isValid: isUuidOrNone });
const providerAccountFilter = useQueryParam('account', { default: '', isValid: isUuidOrNone });
const upstreamModelFilter = useQueryParam('model', { default: '', isValid: isUuidOrNone });
const stateFilter = useQueryParam<AffinityState | ''>('state', {
  default: '',
  isValid: isStateOrNone,
});

function clearFilters(): void {
  users.reset();
  apiKeyFilter.value = '';
  providerFilter.value = '';
  providerAccountFilter.value = '';
  upstreamModelFilter.value = '';
  stateFilter.value = '';
}

users.onChange((includes) => {
  if (!apiKeys.value.some((key) => key.id === apiKeyFilter.value && includes(key.userId)))
    apiKeyFilter.value = '';
  if (
    !providerAccounts.value.some(
      (account) => account.id === providerAccountFilter.value && includes(account.userId),
    )
  )
    providerAccountFilter.value = '';
  if (
    !providers.value.some(
      (provider) => provider.id === providerFilter.value && includes(provider.userId),
    )
  )
    providerFilter.value = '';
  if (
    !loadedAffinities.value.some(
      (row) => row.upstreamModel.id === upstreamModelFilter.value && includes(row.userId),
    )
  )
    upstreamModelFilter.value = '';
});
const providersById = computed(
  () => new Map((providers.value ?? []).map((provider) => [provider.id, provider])),
);

function withPicked(picked: string, known: FilterOption[]): FilterOption[] {
  return [...known, ...missingOptions(picked === '' ? [] : [picked], known)];
}

const apiKeyOptions = computed(() =>
  withPicked(
    apiKeyFilter.value,
    (apiKeys.value ?? []).map((apiKey) => ({ value: apiKey.id, label: users.named(apiKey) })),
  ),
);
const providerOptions = computed(() =>
  withPicked(
    providerFilter.value,
    (providers.value ?? []).map((provider) => ({
      value: provider.id,
      label: users.named(provider),
    })),
  ),
);
const providerAccountOptions = computed(() =>
  withPicked(
    providerAccountFilter.value,
    (providerAccounts.value ?? []).map((account) => ({
      value: account.id,
      label: `${providersById.value.get(account.providerId)?.name ?? 'Deleted Provider'} · ${users.named(account)}`,
    })),
  ),
);
const stateOptions = AFFINITY_STATES.map((value) => ({
  value,
  label: AFFINITY_STATE_LABELS[value],
}));

const {
  data: affinityList,
  error: loadError,
  status,
  refresh,
} = useDashboardApi<AffinityList>(AFFINITIES_PATH, {
  ...users.request('rows'),
  query: computed(() => ({
    apiKeyId: apiKeyFilter.value || undefined,
    providerId: providerFilter.value || undefined,
    providerAccountId: providerAccountFilter.value || undefined,
    state: stateFilter.value || undefined,
  })),
});

const loadedAffinities = computed(() => affinityList.value?.affinities ?? []);

const upstreamModelOptions = computed(() => {
  const namesById = new Map(
    loadedAffinities.value.map((affinity) => [
      affinity.upstreamModel.id,
      affinity.upstreamModel.name,
    ]),
  );
  const known = [...namesById]
    .map(([value, label]) => ({ value, label }))
    .sort((left, right) => left.label.localeCompare(right.label));
  return withPicked(upstreamModelFilter.value, known);
});

const affinitiesOfPickedUpstreamModel = computed(() =>
  upstreamModelFilter.value === ''
    ? loadedAffinities.value
    : loadedAffinities.value.filter(
        (affinity) => affinity.upstreamModel.id === upstreamModelFilter.value,
      ),
);

const conversationCounts = computed(() =>
  conversationCountsByOwner(affinitiesOfPickedUpstreamModel.value),
);

const activeFilters = computed<ActiveFilter[]>(() => [
  ...choiceFilterTokens('API Key', apiKeyFilter, apiKeyOptions.value),
  ...choiceFilterTokens('Provider', providerFilter, providerOptions.value),
  ...choiceFilterTokens('Provider Account', providerAccountFilter, providerAccountOptions.value),
  ...choiceFilterTokens('Upstream Model', upstreamModelFilter, upstreamModelOptions.value),
  ...choiceFilterTokens('State', stateFilter, stateOptions),
]);

function refreshAffinities(): Promise<void> {
  return refresh({ dedupe: 'defer' });
}

const isLoading = computed(() => status.value === 'pending' && !affinityList.value);
const isUnavailable = computed(() => affinityList.value?.available === false);
const search = useQuerySearch();
const isNarrowed = computed(() => activeFilters.value.length > 0 || search.value.trim() !== '');

function providerLogoOf(affinity: Affinity): { logo: string | null; baseUrl: string } {
  const provider = providersById.value.get(affinity.provider.id);
  if (!provider) return { logo: null, baseUrl: '' };
  return { logo: provider.logo, baseUrl: mainBaseUrl(provider.endpoints) };
}

const columns = computed<DataTableColumn<Affinity>[]>(() => [
  ...(users.showOwner ? [{ id: 'workspaceUser', header: 'User', enableHiding: false }] : []),
  {
    id: 'apiKey',
    header: 'API Key',
    enableHiding: false,
    accessorFn: (affinity) => ownerSearchText(affinity.owner),
  },
  {
    id: 'conversation',
    header: 'Conversation',
    accessorFn: (affinity) => affinity.conversationId ?? '',
  },
  {
    id: 'upstreamModel',
    header: 'Upstream Model',
    accessorFn: (affinity) => affinity.upstreamModel.name,
  },
  { id: 'provider', header: 'Provider', accessorFn: (affinity) => affinity.provider.name },
  {
    id: 'providerAccount',
    header: 'Provider Account',
    accessorFn: (affinity) => affinity.providerAccount.name,
  },
  { id: 'state', header: 'State' },
  { id: 'cacheHitRatio', header: 'Cache hit ratio' },
  { id: 'lastUsedAt', header: 'Last used' },
  { id: 'expiresAt', header: 'Expires at' },
]);
</script>

<template>
  <div class="page-view">
    <p v-if="users.warning || choicesError" class="form__error" role="alert">
      {{ users.warning || "Couldn't load filter options." }}
    </p>
    <PageHeading
      title="Affinities"
      description="Bindings of one Conversation of an API Key, or of a User in the Playground, for one Upstream Model to one Provider Account in a Priority Tier, so its requests keep reaching the same prompt cache."
    />

    <EmptyState v-if="isUnavailable" :icon="CloudOff" tone="error">
      <strong>Affinities can't be shown because Redis is unreachable.</strong>
    </EmptyState>

    <template v-else>
      <ul
        v-if="conversationCounts.length"
        class="affinity-counts"
        aria-label="Conversations per API Key"
      >
        <li v-for="owner in conversationCounts" :key="owner.key">
          <span class="affinity-counts__owner">{{
            users.named({ userId: owner.userId, name: owner.label })
          }}</span>
          <span class="affinity-counts__count tabular">{{ owner.count }}</span>
        </li>
      </ul>

      <DataTable
        table-id="affinities"
        label="Affinities"
        search-placeholder="Search API Key, customer, Conversation, model, Provider or account"
        :columns="columns"
        :rows="affinitiesOfPickedUpstreamModel"
        :get-row-id="affinityId"
        :is-loading="isLoading"
        :error="loadError"
        :refresh="refreshAffinities"
        :filters="[...users.tokens, ...activeFilters]"
        @clear-filters="clearFilters"
      >
        <template #filters>
          <div class="data-table-filter">
            <span class="data-table-filter__label" aria-hidden="true">API Key</span>
            <AppSelect
              v-model="apiKeyFilter"
              :options="[{ value: '', label: 'All API Keys' }, ...apiKeyOptions]"
              label="Filter by API Key"
              searchable
            />
          </div>
          <div class="data-table-filter">
            <span class="data-table-filter__label" aria-hidden="true">Provider</span>
            <AppSelect
              v-model="providerFilter"
              :options="[{ value: '', label: 'All Providers' }, ...providerOptions]"
              label="Filter by Provider"
              searchable
            />
          </div>
          <div class="data-table-filter">
            <span class="data-table-filter__label" aria-hidden="true">Provider Account</span>
            <AppSelect
              v-model="providerAccountFilter"
              :options="[{ value: '', label: 'All Provider Accounts' }, ...providerAccountOptions]"
              label="Filter by Provider Account"
              searchable
            />
          </div>
          <div class="data-table-filter">
            <span class="data-table-filter__label" aria-hidden="true">Upstream Model</span>
            <AppSelect
              v-model="upstreamModelFilter"
              :options="[{ value: '', label: 'All Upstream Models' }, ...upstreamModelOptions]"
              label="Filter by Upstream Model"
              searchable
            />
          </div>
          <div class="data-table-filter">
            <span class="data-table-filter__label" aria-hidden="true">State</span>
            <AppSelect
              v-model="stateFilter"
              :options="[{ value: '', label: 'Any state' }, ...stateOptions]"
              label="Filter by state"
            />
          </div>
        </template>
        <template #controls><UserFilter :users="users" /></template>
        <template #cell-workspaceUser="{ row }">{{ users.label(row.userId) }}</template>
        <template #cell-apiKey="{ row: { owner, userId } }">
          <template v-if="owner.kind === 'api-key'">
            <NuxtLink :to="users.path(userId, apiKeyLink(owner.apiKeyName))">{{
              owner.apiKeyName
            }}</NuxtLink>
            <span v-if="owner.customer" class="cell-note">{{ customerLabel(owner.customer) }}</span>
          </template>
          <template v-else>{{ playgroundCallerLabel(owner.userEmail) }}</template>
        </template>
        <template #cell-conversation="{ row: affinity }">
          <code v-if="affinity.conversationId">{{ affinity.conversationId }}</code>
          <template v-else>—</template>
        </template>
        <template #cell-upstreamModel="{ row: affinity }">{{
          affinity.upstreamModel.name
        }}</template>
        <template #cell-provider="{ row: affinity }">
          <span class="table-entity">
            <ProviderLogo
              :logo="providerLogoOf(affinity).logo"
              :name="affinity.provider.name"
              :base-url="providerLogoOf(affinity).baseUrl"
            />
            {{ affinity.provider.name }}
          </span>
        </template>
        <template #cell-providerAccount="{ row: affinity }">{{
          affinity.providerAccount.name
        }}</template>
        <template #cell-state="{ row: affinity }">
          <span :class="['status-badge', AFFINITY_STATE_BADGES[affinity.state]]">{{
            AFFINITY_STATE_LABELS[affinity.state]
          }}</span>
        </template>
        <template #cell-cacheHitRatio="{ row: affinity }">
          <span class="affinity-cache">
            <span class="tabular">{{
              affinity.cacheHitRatio === null ? '—' : percent(affinity.cacheHitRatio)
            }}</span>
            <TooltipProvider v-if="affinity.cacheBroken" :delay-duration="100">
              <Tooltip>
                <TooltipTrigger as-child>
                  <span class="status-badge status-badge--warn" tabindex="0">Broken cache</span>
                </TooltipTrigger>
                <TooltipContent class="affinity-cache__tooltip">{{
                  BROKEN_CACHE_HINT
                }}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </span>
        </template>
        <template #cell-lastUsedAt="{ row: affinity }">
          <span class="tabular">{{ dateTimeFormat.format(new Date(affinity.lastUsedAt)) }}</span>
        </template>
        <template #cell-expiresAt="{ row: affinity }">
          <span class="tabular">{{ dateTimeFormat.format(new Date(affinity.expiresAt)) }}</span>
        </template>
        <template #empty>
          <EmptyState v-if="isNarrowed" :icon="SearchX">
            <strong>No Affinities match.</strong>
          </EmptyState>
          <EmptyState v-else :icon="Magnet">
            <strong>No client is bound to a Provider Account right now.</strong>
          </EmptyState>
        </template>
      </DataTable>
    </template>
  </div>
</template>
