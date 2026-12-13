<script setup lang="ts">
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronRight,
  CircleAlert,
  CirclePause,
  CirclePlay,
  CloudOff,
  Ellipsis,
  Pencil,
  Plus,
  Route,
  SlidersHorizontal,
  Trash2,
} from '@lucide/vue';
import type { RowAction } from '~/components/RowActionsMenu.vue';
import type { UsageTotalsFilter } from '~/components/UsageTotalsPanel.vue';
import { apiErrorMessage } from '~/lib/api';
import type { ComboboxOption } from '~/lib/combobox';
import { isNotFound } from '~/lib/errors';
import { modelNameProblem, publishedModelNames } from '~/lib/modelGroups';
import { TERMS_RISK_BLOCKED_HINT } from '~/lib/settings';
import { isEmptyPolicy, type ParameterPolicy, RULE_KINDS } from '~/lib/parameterPolicy';
import {
  displayNameProblem,
  displayNameValue,
  type ModelDetail,
  modelLabelOf,
  type RouteSummary,
} from '~/lib/routing';
import {
  CAPABILITY_LABELS,
  mainBaseUrl,
  MODEL_KIND_LABELS,
  type Provider,
  isGlobal,
  type UpstreamModel,
  upstreamModelLabel,
  type WorkspaceEntry,
} from '~/lib/upstream';

const workspacePath = useWorkspacePath();

type ModelDialog =
  | { kind: 'edit' }
  | { kind: 'delete' }
  | { kind: 'add-route' }
  | { kind: 'remove-route'; route: RouteSummary }
  | { kind: 'route-policy'; route: RouteSummary };

type ModelActionId = 'toggle' | 'delete';
type RouteActionId = 'move-up' | 'move-down' | 'policy' | 'toggle' | 'remove';

interface RouteBlocker {
  label: string;
  hint?: string;
}

const modelId = String(useRoute().params.id);
const modelPath = `/models/${modelId}`;
const usageFilter: UsageTotalsFilter = { modelId };

const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const { data: model, error: loadError, refresh } = useDashboardApi<ModelDetail>(modelPath);
useMissingResource(() => isNotFound(loadError.value), 'Model');
const { data: providers } = useDashboardApi<Provider[]>('/providers');
const { isBlocked } = useTermsRiskAllowed();
const blockedProviderIds = computed(
  () => new Set((providers.value ?? []).filter(isBlocked).map((provider) => provider.id)),
);

const routes = computed(() => model.value?.routes ?? []);

useHead({ title: () => (model.value ? modelLabelOf(model.value).label : 'Model') });

const providerById = computed(
  () => new Map((providers.value ?? []).map((provider) => [provider.id, provider])),
);

const dialog = ref<ModelDialog | null>(null);
const isDialogOpen = computed({
  get: () => dialog.value !== null,
  set: (isOpen) => {
    if (!isOpen) dialog.value = null;
  },
});
const isSaving = ref(false);
const dialogError = ref('');
const newName = ref('');
const newDisplayName = ref('');
const newGroupIds = ref<string[]>([]);
const newRouteProviderId = ref('');
const newRouteUpstreamModelId = ref('');

const ROUTE_SEARCH_LIMIT = 40;

const newRouteProviderOptions = computed(() => [
  { label: 'All Providers', value: '' },
  ...(providers.value ?? [])
    .filter((provider) =>
      provider.endpoints.some((endpoint) => endpoint.kind === model.value?.kind),
    )
    .map((provider) => ({ label: provider.name, value: provider.id })),
]);

watch(newRouteProviderId, () => {
  newRouteUpstreamModelId.value = '';
});

type UpstreamModelOption = ComboboxOption & WorkspaceEntry;

async function searchRouteUpstreamModels(searchText: string): Promise<UpstreamModelOption[]> {
  if (!model.value) return [];
  const params = new URLSearchParams({
    kind: model.value.kind,
    limit: String(ROUTE_SEARCH_LIMIT),
  });
  if (newRouteProviderId.value) params.set('providerId', newRouteProviderId.value);
  if (searchText.trim()) params.set('q', searchText.trim());
  const found = await $dashboardApi<UpstreamModel[]>(`/upstream-models?${params.toString()}`);
  return found.map((upstreamModel) => ({
    value: upstreamModel.id,
    userId: upstreamModel.userId,
    label: `${providerById.value.get(upstreamModel.providerId)?.name ?? '?'} · ${upstreamModelLabel(upstreamModel)}`,
  }));
}

function openDialog(next: ModelDialog): void {
  dialog.value = next;
  dialogError.value = '';
  if (next.kind === 'edit') {
    newName.value = model.value?.name ?? '';
    newDisplayName.value = model.value?.displayName ?? '';
    newGroupIds.value = (model.value?.groups ?? []).map((group) => group.id);
  }
  if (next.kind === 'add-route') {
    newRouteProviderId.value = '';
    newRouteUpstreamModelId.value = '';
  }
}

async function saveFromDialog(
  write: () => Promise<unknown>,
  successMessage: string,
  failureMessage: string,
): Promise<boolean> {
  isSaving.value = true;
  dialogError.value = '';
  try {
    await write();
    showToast(successMessage);
    dialog.value = null;
    return true;
  } catch (error) {
    dialogError.value = apiErrorMessage(error, failureMessage);
    return false;
  } finally {
    isSaving.value = false;
  }
}

const publishedNames = computed(() => (model.value ? publishedModelNames(model.value) : []));
const hasNoGroup = computed(() => model.value?.groups.length === 0);

function editProblem(): string | null {
  const nameProblem = modelNameProblem(newName.value);
  if (nameProblem) return nameProblem;
  const displayProblem = displayNameProblem(newDisplayName.value);
  if (displayProblem) return displayProblem;
  return newGroupIds.value.length === 0 ? 'Pick at least one Group.' : null;
}

function isSameGroups(current: ModelDetail, groupIds: string[]): boolean {
  return (
    current.groups.length === groupIds.length &&
    current.groups.every((group) => groupIds.includes(group.id))
  );
}

function changedModelFields(current: ModelDetail): {
  name?: string;
  displayName?: string | null;
  groupIds?: string[];
} {
  const displayName = displayNameValue(newDisplayName.value);
  return {
    ...(newName.value === current.name ? {} : { name: newName.value }),
    ...(displayName === current.displayName ? {} : { displayName }),
    ...(isSameGroups(current, newGroupIds.value) ? {} : { groupIds: newGroupIds.value }),
  };
}

async function editModel(): Promise<void> {
  if (!model.value) return;
  const problem = editProblem();
  if (problem) {
    dialogError.value = problem;
    return;
  }
  const changes = changedModelFields(model.value);
  if (Object.keys(changes).length === 0) {
    dialog.value = null;
    return;
  }
  const isSaved = await saveFromDialog(
    () => $dashboardApi(modelPath, { method: 'PATCH', body: changes }),
    `Saved ${newName.value}`,
    "Couldn't save the Model.",
  );
  if (isSaved) await refresh();
}

async function deleteModel(): Promise<void> {
  const name = model.value?.name ?? 'the Model';
  const isDeleted = await saveFromDialog(
    () => $dashboardApi(modelPath, { method: 'DELETE' }),
    `Deleted ${name}`,
    "Couldn't delete the Model.",
  );
  if (isDeleted) await navigateTo(workspacePath('/models'));
}

async function addRoute(): Promise<void> {
  const isAdded = await saveFromDialog(
    () =>
      $dashboardApi(`${modelPath}/routes`, {
        method: 'POST',
        body: { upstreamModelId: newRouteUpstreamModelId.value },
      }),
    'Added the Route',
    "Couldn't add the Route.",
  );
  if (isAdded) await refresh();
}

async function removeRoute(routeToRemove: RouteSummary): Promise<void> {
  const isRemoved = await saveFromDialog(
    () => $dashboardApi(`${modelPath}/routes/${routeToRemove.id}`, { method: 'DELETE' }),
    `Removed the Route to ${routeToRemove.upstreamModel.upstreamModelId}`,
    "Couldn't remove the Route.",
  );
  if (isRemoved) await refresh();
}

const isSavingPolicy = ref(false);
const policyError = ref('');

async function saveModelPolicy(parameterPolicy: ParameterPolicy): Promise<void> {
  isSavingPolicy.value = true;
  policyError.value = '';
  try {
    await $dashboardApi(modelPath, { method: 'PATCH', body: { parameterPolicy } });
    showToast('Saved the Parameter Policy');
    await refresh();
  } catch (error) {
    policyError.value = apiErrorMessage(error, "Couldn't save the Parameter Policy.");
  } finally {
    isSavingPolicy.value = false;
  }
}

async function saveRouteOverride(
  routeToChange: RouteSummary,
  override: ParameterPolicy | null,
): Promise<void> {
  const parameterPolicyOverride = override && !isEmptyPolicy(override) ? override : null;
  const target = routeToChange.upstreamModel.upstreamModelId;
  const isSaved = await saveFromDialog(
    () =>
      $dashboardApi(`${modelPath}/routes/${routeToChange.id}`, {
        method: 'PATCH',
        body: { parameterPolicyOverride },
      }),
    parameterPolicyOverride
      ? `Saved the override for ${target}`
      : `Removed the override for ${target}`,
    "Couldn't save the override.",
  );
  if (isSaved) await refresh();
}

const isSavingCacheBreakpoints = ref(false);

async function toggleCacheBreakpoints(): Promise<void> {
  if (!model.value) return;
  const hasAutomaticCacheBreakpoints = !model.value.hasAutomaticCacheBreakpoints;
  isSavingCacheBreakpoints.value = true;
  try {
    await $dashboardApi(modelPath, { method: 'PATCH', body: { hasAutomaticCacheBreakpoints } });
    showToast(`Turned automatic cache breakpoints ${hasAutomaticCacheBreakpoints ? 'on' : 'off'}`);
    await refresh();
  } catch (error) {
    showToast(apiErrorMessage(error, "Couldn't update the cache breakpoints."));
  } finally {
    isSavingCacheBreakpoints.value = false;
  }
}

async function toggleModel(): Promise<void> {
  if (!model.value) return;
  const { isEnabled, name } = model.value;
  try {
    await $dashboardApi(modelPath, { method: 'PATCH', body: { isEnabled: !isEnabled } });
    showToast(`${isEnabled ? 'Disabled' : 'Enabled'} ${name}`);
    await refresh();
  } catch (error) {
    showToast(apiErrorMessage(error, `Couldn't update ${name}.`));
  }
}

async function toggleRoute(routeToToggle: RouteSummary): Promise<void> {
  try {
    await $dashboardApi(`${modelPath}/routes/${routeToToggle.id}`, {
      method: 'PATCH',
      body: { isEnabled: !routeToToggle.isEnabled },
    });
    showToast(
      `${routeToToggle.isEnabled ? 'Disabled' : 'Enabled'} the Route to ${routeToToggle.upstreamModel.upstreamModelId}`,
    );
    await refresh();
  } catch (error) {
    showToast(apiErrorMessage(error, "Couldn't update the Route."));
  }
}

async function moveRoute(index: number, offset: -1 | 1): Promise<void> {
  const routeIds = (model.value?.routes ?? []).map((routeInOrder) => routeInOrder.id);
  const neighbourIndex = index + offset;
  const movedId = routeIds[index];
  const neighbourId = routeIds[neighbourIndex];
  if (movedId === undefined || neighbourId === undefined) return;
  routeIds[index] = neighbourId;
  routeIds[neighbourIndex] = movedId;
  try {
    await $dashboardApi(`${modelPath}/route-order`, { method: 'PUT', body: { routeIds } });
    await refresh();
  } catch (error) {
    showToast(apiErrorMessage(error, "Couldn't save the new Route order."));
  }
}

const statusLabel = computed(() => (model.value?.isEnabled ? 'Enabled' : 'Disabled'));

const modelActions = computed<RowAction<ModelActionId>[]>(() => [
  model.value?.isEnabled
    ? { id: 'toggle', label: 'Disable', icon: CirclePause }
    : { id: 'toggle', label: 'Enable', icon: CirclePlay },
  { id: 'delete', label: 'Delete', icon: Trash2, isDestructive: true },
]);

function handleModelAction(id: ModelActionId): void {
  if (id === 'toggle') void toggleModel();
  else openDialog({ kind: 'delete' });
}

function routeBlockerOf(modelRoute: RouteSummary): RouteBlocker | null {
  if (!modelRoute.isEnabled) return { label: 'Route disabled' };
  if (!modelRoute.provider.isEnabled) return { label: 'Provider disabled' };
  if (blockedProviderIds.value.has(modelRoute.provider.id)) {
    return { label: 'Blocked: terms risk', hint: TERMS_RISK_BLOCKED_HINT };
  }
  if (!modelRoute.upstreamModel.isEnabled) return { label: 'Upstream Model disabled' };
  if (modelRoute.enabledProviderAccountCount === 0) {
    return {
      label: 'No enabled Provider Account',
      hint: `${modelRoute.provider.name} has no enabled Provider Account, so this Route can't serve requests.`,
    };
  }
  return null;
}

const routeRows = computed(() =>
  routes.value.map((modelRoute) => {
    const provider = providerById.value.get(modelRoute.provider.id);
    return {
      route: modelRoute,
      blocker: routeBlockerOf(modelRoute),
      logo: provider?.logo ?? null,
      baseUrl: provider ? mainBaseUrl(provider.endpoints) : '',
    };
  }),
);

const routesDescription = computed(() =>
  routes.value.length === 1
    ? 'Add a second Route as a fallback if this one fails.'
    : 'Tried in this order. A failed Route falls back to the next one.',
);

function accountCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'account' : 'accounts'} enabled`;
}

function routeActionsFor(modelRoute: RouteSummary, index: number): RowAction<RouteActionId>[] {
  return [
    { id: 'move-up', label: 'Move up', icon: ArrowUp, isDisabled: index === 0 },
    {
      id: 'move-down',
      label: 'Move down',
      icon: ArrowDown,
      isDisabled: index === routes.value.length - 1,
    },
    { id: 'policy', label: 'Policy override', icon: SlidersHorizontal },
    modelRoute.isEnabled
      ? { id: 'toggle', label: 'Disable', icon: CirclePause }
      : { id: 'toggle', label: 'Enable', icon: CirclePlay },
    { id: 'remove', label: 'Remove', icon: Trash2, isDestructive: true },
  ];
}

function handleRouteAction(modelRoute: RouteSummary, index: number, id: RouteActionId): void {
  if (id === 'move-up') void moveRoute(index, -1);
  else if (id === 'move-down') void moveRoute(index, 1);
  else if (id === 'policy') openDialog({ kind: 'route-policy', route: modelRoute });
  else if (id === 'toggle') void toggleRoute(modelRoute);
  else openDialog({ kind: 'remove-route', route: modelRoute });
}

function overriddenParameterCount(policy: ParameterPolicy): number {
  const parameterNames = new Set<string>();
  for (const { kind } of RULE_KINDS) {
    for (const name of Object.keys(policy[kind] ?? {})) parameterNames.add(name);
  }
  return parameterNames.size;
}

const policySummary = computed(() => {
  const policy = model.value?.parameterPolicy;
  const notSet = 'Parameter Policy not set';
  if (!policy || isEmptyPolicy(policy)) return notSet;
  const parameterCount = overriddenParameterCount(policy);
  const parts: string[] = [];
  if (parameterCount > 0) {
    parts.push(`${parameterCount} ${parameterCount === 1 ? 'parameter' : 'parameters'} overridden`);
  }
  if (policy.systemPrompt?.trim()) parts.push('System prompt set');
  return parts.length > 0 ? parts.join(' · ') : notSet;
});

const cachingSummary = computed(
  () => `Prompt caching ${model.value?.hasAutomaticCacheBreakpoints ? 'on' : 'off'}`,
);
</script>

<template>
  <div class="page-view">
    <EmptyState v-if="loadError" class="panel" :icon="CloudOff" tone="error">
      <strong>Couldn't load this Model.</strong
      ><button class="button data-table__retry" type="button" @click="refresh()">Retry</button>
    </EmptyState>

    <template v-else-if="!model">
      <section class="page-heading" aria-busy="true">
        <div>
          <h1>Model</h1>
        </div>
        <div class="page-heading__controls">
          <button class="button" type="button" disabled><Pencil :size="14" /> Edit</button>
          <button
            class="icon-button row-actions-trigger"
            type="button"
            aria-label="More actions"
            disabled
          >
            <Ellipsis :size="16" aria-hidden="true" />
          </button>
        </div>
      </section>
      <section class="panel loading-panel" aria-busy="true">
        <AppSpinner />
      </section>
    </template>

    <template v-else>
      <PageHeading :title="modelLabelOf(model).label">
        <template #title-note>
          <code v-if="model.displayName" class="page-heading__note">{{ model.name }}</code>
          <p class="model-status" :class="{ 'model-status--off': !model.isEnabled }">
            <span class="model-status__dot" aria-hidden="true" />
            {{ statusLabel }} ·
            <span :title="`Routes go only to ${MODEL_KIND_LABELS[model.kind]} Upstream Models`">{{
              MODEL_KIND_LABELS[model.kind]
            }}</span>
          </p>
        </template>
        <button class="button" type="button" @click="openDialog({ kind: 'edit' })">
          <Pencil :size="14" /> Edit
        </button>
        <RowActionsMenu
          :label="`More actions for ${modelLabelOf(model).label}`"
          :actions="modelActions"
          @select="handleModelAction"
        />
      </PageHeading>

      <div class="model-detail">
        <p v-if="!model.isEnabled" class="model-notice" role="status">
          <CircleAlert :size="14" aria-hidden="true" />
          <span>This Model is disabled. Clients get no response from it until you enable it.</span>
        </p>

        <section class="panel" aria-labelledby="model-use-heading">
          <div class="panel-heading">
            <div>
              <h2 id="model-use-heading">Use this model</h2>
              <p v-if="hasNoGroup">
                This Model is in no Group, so clients send its bare name. Edit it to pick a Group.
              </p>
              <p v-else>
                Send this as <code>model</code> from any OpenAI- or Anthropic-compatible client,
                such as a coding agent.
              </p>
            </div>
          </div>
          <div class="panel-body">
            <ul class="published-names">
              <li v-for="publishedName in publishedNames" :key="publishedName">
                <code>{{ publishedName }}</code>
                <CopyIconButton :text="publishedName" label="model name" />
              </li>
              <li v-if="hasNoGroup" class="published-names__note">
                <span class="status-badge status-badge--warn">No group</span>
              </li>
            </ul>
          </div>
        </section>

        <section class="model-traffic" aria-labelledby="model-traffic-heading">
          <UsageTotalsPanel :filter="usageFilter">
            <template #heading>
              <h2 id="model-traffic-heading" class="model-traffic__title">Traffic</h2>
            </template>
            <template #tools="{ range }">
              <NuxtLink
                class="button button--quiet"
                :to="{ path: workspacePath('/usage'), query: { model: model.id, range } }"
              >
                View in Usage <ArrowRight :size="14" />
              </NuxtLink>
            </template>
          </UsageTotalsPanel>
        </section>

        <section class="panel" aria-labelledby="model-routes-heading">
          <div class="panel-heading">
            <div>
              <h2 id="model-routes-heading">Routes</h2>
              <p>{{ routesDescription }}</p>
            </div>
            <div class="panel-heading__tools">
              <button
                class="button button--primary"
                type="button"
                @click="openDialog({ kind: 'add-route' })"
              >
                <Plus :size="14" /> Add Route
              </button>
            </div>
          </div>
          <div class="panel-body">
            <ol v-if="routeRows.length > 0" class="route-list route-list--editable">
              <li
                v-for="({ route: modelRoute, blocker, logo, baseUrl }, index) in routeRows"
                :key="modelRoute.id"
                class="route-list__item"
                :class="{ 'route-list__item--blocked': blocker }"
              >
                <span class="route-list__order tabular" aria-hidden="true">{{ index + 1 }}</span>
                <ProviderLogo
                  class="provider-mark--sm"
                  :logo="logo"
                  :name="modelRoute.provider.name"
                  :base-url="baseUrl"
                />
                <span class="route-list__body">
                  <strong>{{ modelRoute.upstreamModel.upstreamModelId }}</strong>
                  <span class="route-list__meta">
                    {{ modelRoute.provider.name }}
                    <template v-if="!blocker">
                      · {{ accountCountLabel(modelRoute.enabledProviderAccountCount) }}
                    </template>
                    <template v-if="modelRoute.parameterPolicyOverride">
                      · Overrides the Parameter Policy
                    </template>
                  </span>
                </span>
                <span class="route-list__tags">
                  <span
                    v-if="blocker"
                    class="status-badge status-badge--warn"
                    :title="blocker.hint"
                    >{{ blocker.label }}</span
                  >
                  <template v-else>
                    <span
                      v-for="capability in modelRoute.upstreamModel.capabilities"
                      :key="capability"
                      class="chip"
                      >{{ CAPABILITY_LABELS[capability] }}</span
                    >
                  </template>
                </span>
                <span class="route-list__actions">
                  <RowActionsMenu
                    :label="`Actions for the Route to ${modelRoute.upstreamModel.upstreamModelId}`"
                    :actions="routeActionsFor(modelRoute, index)"
                    @select="(id) => handleRouteAction(modelRoute, index, id)"
                  />
                </span>
              </li>
            </ol>
            <EmptyState v-else :icon="Route">
              <strong>No Routes yet.</strong><span>Add a Route to start serving.</span>
            </EmptyState>
          </div>
        </section>

        <details class="panel model-advanced">
          <summary class="model-advanced__summary">
            <ChevronRight :size="14" class="model-advanced__chevron" aria-hidden="true" />
            <span class="model-advanced__label">Advanced</span>
            <span class="model-advanced__state">
              <template v-if="model.kind === 'chat'">
                Persona {{ model.personaEnabled ? 'on' : 'off' }} ·
              </template>
              {{ policySummary }} · {{ cachingSummary }}
            </span>
          </summary>

          <ModelPersona v-if="model.kind === 'chat'" :model="model" :refresh="refresh" />

          <section class="model-advanced__section" aria-labelledby="model-policy-heading">
            <h3 id="model-policy-heading">Parameter Policy</h3>
            <p class="model-advanced__intro">
              With nothing set, client parameters pass through unchanged. A Route's override wins
              for the parameters it sets.
            </p>
            <dl class="policy-guide">
              <div>
                <dt>Default</dt>
                <dd>Used when the client sends nothing for that parameter.</dd>
              </div>
              <div>
                <dt>Forced</dt>
                <dd>Always replaces the client's value.</dd>
              </div>
              <div>
                <dt>Cap</dt>
                <dd>Upper limit: higher values are lowered to it.</dd>
              </div>
            </dl>
            <ParameterPolicyEditor
              :policy="model.parameterPolicy"
              :is-saving="isSavingPolicy"
              :error="policyError"
              submit-label="Save policy"
              @save="saveModelPolicy"
            />
          </section>

          <section class="model-advanced__section" aria-labelledby="model-caching-heading">
            <h3 id="model-caching-heading">Prompt caching</h3>
            <p class="model-advanced__intro">
              On Routes to anthropic-messages Providers, the gateway marks the end of the tools, the
              end of the system prompt and the latest turn for caching, unless the client marked the
              request itself.
            </p>
            <label class="check-field"
              ><input
                type="checkbox"
                :checked="model.hasAutomaticCacheBreakpoints"
                :disabled="isSavingCacheBreakpoints"
                @change="toggleCacheBreakpoints"
              />
              Automatic cache breakpoints</label
            >
          </section>
        </details>
      </div>
    </template>

    <AppDialog
      v-if="dialog?.kind === 'edit'"
      hide-description
      v-model:open="isDialogOpen"
      title="Edit Model"
      description="Clients that still send an old name, or a Group it left, get an unknown-model error."
    >
      <form class="form" @submit.prevent="editModel">
        <label class="field"
          ><span class="field__label">Name</span
          ><input v-model="newName" class="text-input" autocomplete="off" required
        /></label>
        <p v-if="modelNameProblem(newName)" class="form__error" role="alert">
          {{ modelNameProblem(newName) }}
        </p>
        <label class="field"
          ><span class="field__label">Display name (optional)</span
          ><input
            v-model="newDisplayName"
            class="text-input"
            autocomplete="off"
            placeholder="e.g. DeepSeek V4.1 Flash"
        /></label>
        <p v-if="displayNameProblem(newDisplayName)" class="form__error" role="alert">
          {{ displayNameProblem(newDisplayName) }}
        </p>
        <ModelGroupPicker v-model="newGroupIds" />
        <p v-if="hasNoGroup" class="form__warning" role="note">
          Pick at least one Group to save. Clients then send "&lt;group slug&gt;/{{ model?.name }}"
          instead of the bare name.
        </p>
        <p v-if="dialogError" class="form__error" role="alert">{{ dialogError }}</p>
        <div class="dialog__actions">
          <button class="button" type="button" @click="dialog = null">Cancel</button>
          <button class="button button--primary" type="submit" :disabled="isSaving">Save</button>
        </div>
      </form>
    </AppDialog>

    <AppDialog
      v-if="dialog?.kind === 'add-route'"
      hide-description
      v-model:open="isDialogOpen"
      title="Add Route"
      description="Search by model or Provider, or narrow the list to one Provider first. The new Route goes last. Move it up to try it sooner."
    >
      <form class="form" @submit.prevent="addRoute">
        <div class="field">
          <span class="field__label">Provider (optional)</span>
          <AppSelect
            v-model="newRouteProviderId"
            :options="newRouteProviderOptions"
            label="Filter Upstream Models by Provider"
          />
        </div>
        <div class="field">
          <span class="field__label">Upstream Model</span>
          <AppCombobox
            :key="newRouteProviderId"
            v-model="newRouteUpstreamModelId"
            :search="searchRouteUpstreamModels"
            label="Upstream Model"
            placeholder="Search Upstream Models"
            search-placeholder="Search by model or Provider…"
            empty-text="No Upstream Model matches. Try another search or Provider."
          >
            <template #option-badge="{ option }">
              <WorkspaceScopeBadge v-if="!isGlobal(option)" :entry="option" />
            </template>
          </AppCombobox>
        </div>
        <p v-if="dialogError" class="form__error" role="alert">{{ dialogError }}</p>
        <div class="dialog__actions">
          <button class="button" type="button" @click="dialog = null">Cancel</button>
          <button
            class="button button--primary"
            type="submit"
            :disabled="isSaving || !newRouteUpstreamModelId"
          >
            Add Route
          </button>
        </div>
      </form>
    </AppDialog>

    <AppDialog
      v-if="dialog?.kind === 'remove-route'"
      v-model:open="isDialogOpen"
      title="Remove Route"
      :description="`${model?.name} stops sending requests to ${dialog.route.provider.name} · ${dialog.route.upstreamModel.upstreamModelId}.`"
    >
      <p v-if="dialogError" class="form__error" role="alert">{{ dialogError }}</p>
      <div class="dialog__actions">
        <button class="button" type="button" @click="dialog = null">Cancel</button>
        <button
          class="button button--danger"
          type="button"
          :disabled="isSaving"
          @click="removeRoute(dialog.route)"
        >
          Remove Route
        </button>
      </div>
    </AppDialog>

    <AppDialog
      v-if="dialog?.kind === 'route-policy'"
      v-model:open="isDialogOpen"
      wide
      title="Route override"
      :description="`For requests sent to ${dialog.route.provider.name} · ${dialog.route.upstreamModel.upstreamModelId}, each parameter set here takes all its rules from this override instead of the Model's policy. A system prompt here replaces the Model's.`"
    >
      <ParameterPolicyEditor
        :policy="dialog.route.parameterPolicyOverride"
        :is-saving="isSaving"
        :error="dialogError"
        submit-label="Save override"
        @save="saveRouteOverride(dialog.route, $event)"
      >
        <template #actions>
          <button class="button" type="button" @click="dialog = null">Cancel</button>
          <button
            v-if="dialog.route.parameterPolicyOverride"
            class="button button--danger"
            type="button"
            :disabled="isSaving"
            @click="saveRouteOverride(dialog.route, null)"
          >
            Remove override
          </button>
        </template>
      </ParameterPolicyEditor>
    </AppDialog>

    <AppDialog
      v-if="dialog?.kind === 'delete'"
      v-model:open="isDialogOpen"
      title="Delete Model"
      :description="`${model?.name} and its Routes are deleted, and clients sending it get an unknown-model error. This can't be undone.`"
    >
      <p v-if="dialogError" class="form__error" role="alert">{{ dialogError }}</p>
      <div class="dialog__actions">
        <button class="button" type="button" @click="dialog = null">Cancel</button>
        <button
          class="button button--danger"
          type="button"
          :disabled="isSaving"
          @click="deleteModel"
        >
          Delete Model
        </button>
      </div>
    </AppDialog>
  </div>
</template>
