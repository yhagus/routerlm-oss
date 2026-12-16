<script setup lang="ts">
import {
  ArrowLeft,
  BadgeCheck,
  CircleAlert,
  CloudOff,
  Pencil,
  Plus,
  Power,
  Trash2,
} from '@lucide/vue';
import { useIntervalFn } from '@vueuse/core';
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui';
import { apiErrorMessage } from '~/lib/api';
import { TERMS_RISK_BLOCKED_HINT } from '~/lib/settings';
import {
  accountStateOf,
  baseUrlHost,
  providerStats,
  unroutableReason,
} from '~/lib/providerOverview';
import {
  type Provider,
  type ProviderAccount,
  type UpstreamModel,
  servesProtocol,
  mainBaseUrl,
  MODEL_KIND_LABELS,
  OAUTH_LOGIN_FLOW_LABELS,
  PROTOCOL_LABELS,
  officialLabHint,
  verifiedHint,
} from '~/lib/upstream';
import { workspaceDataKey, workspaceUserIdOf } from '~/lib/workspaceScope';

const workspacePath = useWorkspacePath();

const TABS = ['accounts', 'models', 'configuration'] as const;
type Tab = (typeof TABS)[number];

const route = useRoute();
const providerId = String(route.params.id);

const { isBlocked } = useTermsRiskAllowed();
const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const PROVIDERS_KEY = 'provider-detail:providers';
const ACCOUNTS_KEY = 'provider-detail:accounts';
const MODELS_KEY = 'provider-detail:models';
const workspaceUserId = workspaceUserIdOf(route);
clearNuxtData(
  [PROVIDERS_KEY, ACCOUNTS_KEY, MODELS_KEY].map((key) => workspaceDataKey(key, workspaceUserId)),
);

const {
  data: providers,
  status: providersStatus,
  error: loadError,
  refresh: refreshProviders,
} = useDashboardApi<Provider[]>('/providers', { key: PROVIDERS_KEY, immediate: false });
const {
  data: accounts,
  status: accountsStatus,
  error: accountsError,
  refresh: refreshAccounts,
} = useDashboardApi<ProviderAccount[]>('/provider-accounts', {
  key: ACCOUNTS_KEY,
  immediate: false,
});
const {
  data: models,
  status: modelsStatus,
  error: modelsError,
  refresh: refreshModels,
} = useDashboardApi<UpstreamModel[]>('/upstream-models', { key: MODELS_KEY, immediate: false });

const isLoadingAccounts = computed(() => accountsStatus.value === 'pending' && !accounts.value);
const isLoadingModels = computed(() => modelsStatus.value === 'pending' && !models.value);

const provider = computed(() => providers.value?.find((each) => each.id === providerId));
const mayChange = useMayChange();
const mayChangeProvider = computed(() => provider.value !== undefined && mayChange(provider.value));
const configurationDescription = computed(() => {
  const howCalled = `How the gateway calls ${provider.value?.name ?? 'this Provider'}.`;
  return mayChangeProvider.value
    ? howCalled
    : `${howCalled} A Maintainer manages this global Provider.`;
});
const ownAccounts = computed(() =>
  (accounts.value ?? []).filter((account) => account.providerId === providerId),
);
const ownModels = computed(() =>
  (models.value ?? []).filter((model) => model.providerId === providerId),
);

useMissingResource(() => Boolean(providers.value) && !provider.value, 'Provider');

useHead({ title: () => provider.value?.name ?? 'Provider' });

const loadedAt = ref(Date.now());

async function refresh(): Promise<void> {
  await Promise.all([refreshProviders(), refreshAccounts(), refreshModels()]);
  loadedAt.value = Date.now();
}

const stats = computed(() =>
  provider.value
    ? providerStats(provider.value, ownAccounts.value, ownModels.value, loadedAt.value)
    : null,
);
const readyAccounts = computed(
  () =>
    ownAccounts.value.filter((account) => accountStateOf(account, loadedAt.value) === 'ready')
      .length,
);
const enabledModels = computed(() => ownModels.value.filter((model) => model.isEnabled).length);
const showsUnroutableAlert = computed(() => {
  if (stats.value?.isUnroutable !== true) return false;
  if (!accounts.value || accountsError.value) return false;
  if (stats.value.accounts.ready === 0) return true;
  return Boolean(models.value) && !modelsError.value;
});

const activeTab = useQueryParam<Tab>('tab', { default: 'accounts', isValid: oneOf(TABS) });

watch(activeTab, () => void refresh(), { immediate: true });

const WARM_UP_REFRESH_MS = 30_000;
useIntervalFn(() => {
  if (document.hidden || activeTab.value !== 'accounts' || accountsStatus.value === 'pending')
    return;
  if (ownAccounts.value.some((account) => account.warmUp)) void refreshAccounts();
}, WARM_UP_REFRESH_MS);

const isEditOpen = ref(false);
const isDeleteOpen = ref(false);
const isDeleting = ref(false);
const deleteError = ref('');

function openDelete(): void {
  deleteError.value = '';
  isDeleteOpen.value = true;
}

async function deleteProvider(): Promise<void> {
  if (!provider.value) return;
  const { name } = provider.value;
  isDeleting.value = true;
  deleteError.value = '';
  try {
    await $dashboardApi(`/providers/${providerId}`, { method: 'DELETE' });
    showToast(`Deleted ${name}`);
    isDeleteOpen.value = false;
    await navigateTo(workspacePath('/providers'));
  } catch (error) {
    deleteError.value = apiErrorMessage(error, "Couldn't delete the Provider.");
  } finally {
    isDeleting.value = false;
  }
}

async function toggleProvider(): Promise<void> {
  if (!provider.value) return;
  const { isEnabled, name } = provider.value;
  try {
    await $dashboardApi(`/providers/${providerId}`, {
      method: 'PATCH',
      body: { isEnabled: !isEnabled },
    });
    showToast(`${isEnabled ? 'Disabled' : 'Enabled'} ${name}`);
    await refresh();
  } catch (error) {
    showToast(apiErrorMessage(error, `Couldn't update ${name}.`));
  }
}

async function toggleVerified(): Promise<void> {
  if (!provider.value) return;
  const { verified, name } = provider.value;
  try {
    await $dashboardApi(`/providers/${providerId}`, {
      method: 'PATCH',
      body: { verified: !verified },
    });
    showToast(`Marked ${name} ${verified ? 'unverified' : 'verified'}`);
    await refresh();
  } catch (error) {
    showToast(apiErrorMessage(error, `Couldn't update ${name}.`));
  }
}

const REASONING_LABELS: Record<string, string> = {
  'all-assistant-turns': 'Every assistant turn',
  'tool-call-turns': 'Turns with tool calls',
};

const oauthLoginSummary = computed(() => {
  const login = provider.value?.oauthLogin;
  if (!login) return null;
  const label = OAUTH_LOGIN_FLOW_LABELS[login.flow];
  if (login.flow !== 'google-ai-plan') return { label, note: null };
  return login.clientId === '' || login.clientSecret === ''
    ? { label, note: 'Client id and secret not set — edit the Provider to add them' }
    : { label, note: login.clientId };
});

function requestFields(target: Provider): string {
  const fields = [
    target.quirks.acceptsCacheControl ? 'cache_control markers' : null,
    target.quirks.acceptsPromptCacheKey ? 'prompt_cache_key' : null,
    target.quirks.usesMaxCompletionTokens ? 'max_completion_tokens' : null,
  ].filter((field) => field !== null);
  return fields.length ? fields.join(', ') : 'None';
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
</script>

<template>
  <div class="page-view">
    <NuxtLink class="back-link" :to="workspacePath('/providers')"
      ><ArrowLeft :size="13" /> Providers</NuxtLink
    >

    <EmptyState
      v-if="loadError"
      class="panel empty-state--standalone"
      :icon="CloudOff"
      tone="error"
    >
      <strong>Couldn't load this Provider.</strong
      ><button class="button data-table__retry" type="button" @click="refresh()">Retry</button>
    </EmptyState>

    <template v-else-if="!provider">
      <section class="provider-hero" aria-busy="true">
        <div class="provider-hero__title">
          <h1>Provider</h1>
        </div>
        <div class="provider-hero__actions">
          <button class="button" type="button" disabled><Pencil :size="14" /> Edit</button>
        </div>
      </section>
      <section class="panel loading-panel" aria-busy="true">
        <AppSpinner />
      </section>
    </template>

    <template v-else>
      <section
        class="provider-hero"
        :class="{ 'provider-hero--off': !provider.isEnabled || isBlocked(provider) }"
      >
        <ProviderLogo
          :logo="provider.logo"
          :name="provider.name"
          :base-url="mainBaseUrl(provider.endpoints)"
        />
        <div class="provider-hero__title">
          <div class="provider-hero__name">
            <h1>{{ provider.name }}</h1>
            <span
              v-if="provider.officialLab"
              class="official-lab-mark"
              role="img"
              aria-label="Official Lab"
              :title="officialLabHint(provider.name)"
              ><BadgeCheck :size="18" aria-hidden="true"
            /></span>
            <span
              v-if="provider.verified"
              class="verified-mark"
              role="img"
              aria-label="Verified"
              :title="verifiedHint(provider.verifiedAt)"
              ><BadgeCheck :size="18" aria-hidden="true"
            /></span>
            <WorkspaceScopeBadge :entry="provider" />
          </div>
          <p class="provider-hero__meta">
            <span class="provider-hero__endpoints"
              ><ProviderEndpointSummary :endpoints="provider.endpoints"
            /></span>
            <span :title="mainBaseUrl(provider.endpoints)">{{
              baseUrlHost(mainBaseUrl(provider.endpoints))
            }}</span>
            <span class="provider-hero__slug">{{ provider.slug }}</span>
            <span v-if="isBlocked(provider)" :title="TERMS_RISK_BLOCKED_HINT"
              >Blocked: terms risk</span
            >
          </p>
        </div>
        <div class="provider-hero__actions">
          <span
            class="status-badge"
            :class="provider.isEnabled ? 'status-badge--good' : 'status-badge--warn'"
            >{{ provider.isEnabled ? 'Enabled' : 'Disabled' }}</span
          >
          <template v-if="mayChangeProvider">
            <button class="button" type="button" @click="isEditOpen = true">
              <Pencil :size="14" /> Edit
            </button>
            <button class="button" type="button" @click="toggleProvider">
              <Power :size="14" /> {{ provider.isEnabled ? 'Disable' : 'Enable' }}
            </button>
            <button
              class="button"
              type="button"
              :aria-label="`Mark ${provider.name} ${provider.verified ? 'unverified' : 'verified'}`"
              @click="toggleVerified"
            >
              <BadgeCheck :size="14" />
              {{ provider.verified ? 'Mark unverified' : 'Mark verified' }}
            </button>
            <button
              v-if="!provider.isFromCatalog"
              class="icon-action icon-action--danger"
              type="button"
              :aria-label="`Delete ${provider.name}`"
              title="Delete"
              @click="openDelete"
            >
              <Trash2 :size="15" />
            </button>
          </template>
        </div>
      </section>

      <p v-if="showsUnroutableAlert && stats" class="provider-hero__alert">
        <CircleAlert :size="13" /> {{ unroutableReason(provider, stats) }}
      </p>

      <TabsRoot v-model="activeTab" class="tabs">
        <TabsList class="tabs__list" aria-label="Provider sections">
          <TabsTrigger class="tabs__trigger" value="accounts">
            Accounts
            <AppSpinner v-if="isLoadingAccounts" label="" />
            <span v-else-if="accounts" class="tabs__count tabular"
              >{{ readyAccounts }}/{{ ownAccounts.length }}</span
            >
          </TabsTrigger>
          <TabsTrigger class="tabs__trigger" value="models">
            Models
            <AppSpinner v-if="isLoadingModels" label="" />
            <span v-else-if="models" class="tabs__count tabular"
              >{{ enabledModels }}/{{ ownModels.length }}</span
            >
          </TabsTrigger>
          <TabsTrigger class="tabs__trigger" value="configuration">Configuration</TabsTrigger>
        </TabsList>

        <TabsContent value="accounts" class="tabs__panel">
          <EmptyState
            v-if="accountsError"
            class="panel empty-state--standalone"
            :icon="CloudOff"
            tone="error"
          >
            <strong>Couldn't load Provider Accounts.</strong>
          </EmptyState>
          <ProviderAccountsPanel
            v-else
            :provider="provider"
            :accounts="ownAccounts"
            :models="ownModels"
            :refresh="refresh"
            :is-loading="isLoadingAccounts"
          />
        </TabsContent>

        <TabsContent value="models" class="tabs__panel">
          <UpstreamModelBrowser
            :provider="provider"
            :providers="providers ?? []"
            :provider-accounts="accounts"
            :upstream-models="models ?? []"
            :refresh="refresh"
            :is-loading="isLoadingModels"
            :error="modelsError"
          >
            <template #actions="{ openCreate }">
              <ModelDiscovery :providers="[provider]" :accounts="accounts" :refresh="refresh" />
              <button class="button button--primary" type="button" @click="openCreate">
                <Plus :size="14" /> Add Model
              </button>
            </template>
          </UpstreamModelBrowser>
        </TabsContent>

        <TabsContent value="configuration" class="tabs__panel">
          <section class="panel">
            <div class="panel-heading">
              <div>
                <h2>Configuration</h2>
                <p>{{ configurationDescription }}</p>
              </div>
              <div v-if="mayChangeProvider" class="panel-heading__tools">
                <button class="button" type="button" @click="isEditOpen = true">
                  <Pencil :size="14" /> Edit
                </button>
              </div>
            </div>
            <dl class="config-list">
              <div v-for="endpoint in provider.endpoints" :key="endpoint.kind">
                <dt>{{ MODEL_KIND_LABELS[endpoint.kind] }} endpoint</dt>
                <dd>
                  {{ PROTOCOL_LABELS[endpoint.protocol] }}
                  <span class="cell-note">{{ endpoint.protocol }}</span>
                  <span class="config-list__url">{{ endpoint.baseUrl }}</span>
                </dd>
              </div>
              <div>
                <dt>Authentication</dt>
                <dd>
                  {{
                    provider.authStyle === 'bearer' ? 'Authorization: Bearer' : 'x-api-key header'
                  }}
                </dd>
              </div>
              <div v-if="oauthLoginSummary">
                <dt>OAuth Login</dt>
                <dd>
                  {{ oauthLoginSummary.label }}
                  <span v-if="oauthLoginSummary.note" class="cell-note">{{
                    oauthLoginSummary.note
                  }}</span>
                </dd>
              </div>
              <div>
                <dt>Slug</dt>
                <dd>{{ provider.slug }}</dd>
              </div>
              <template v-if="servesProtocol(provider.endpoints, 'openai-chat')">
                <div>
                  <dt>Reasoning in history</dt>
                  <dd>
                    {{
                      provider.quirks.reasoningContentInHistory
                        ? REASONING_LABELS[provider.quirks.reasoningContentInHistory]
                        : 'Not needed'
                    }}
                  </dd>
                </div>
                <div>
                  <dt>Request fields</dt>
                  <dd>{{ requestFields(provider) }}</dd>
                </div>
              </template>
              <div v-if="servesProtocol(provider.endpoints, 'anthropic-messages')">
                <dt>Cache marker limit</dt>
                <dd class="tabular">
                  {{ provider.quirks.cacheMarkerLimit ?? 4
                  }}<span v-if="provider.quirks.cacheMarkerLimit === undefined" class="cell-note"
                    >default</span
                  >
                </dd>
              </div>
              <div>
                <dt>Source</dt>
                <dd>{{ provider.isFromCatalog ? 'Catalog' : 'Added by hand' }}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd class="tabular">{{ dateFormat.format(new Date(provider.updatedAt)) }}</dd>
              </div>
            </dl>
          </section>
        </TabsContent>
      </TabsRoot>

      <ProviderFormDialog v-model:open="isEditOpen" :provider="provider" @saved="refresh" />

      <AppDialog
        v-model:open="isDeleteOpen"
        title="Delete Provider"
        :description="`${provider.name} is deleted with its Provider Accounts and Upstream Models. This can't be undone.`"
      >
        <p v-if="deleteError" class="form__error" role="alert">{{ deleteError }}</p>
        <div class="dialog__actions">
          <button class="button" type="button" @click="isDeleteOpen = false">Cancel</button>
          <button
            class="button button--danger"
            type="button"
            :disabled="isDeleting"
            @click="deleteProvider"
          >
            Delete Provider
          </button>
        </div>
      </AppDialog>
    </template>
  </div>
</template>
