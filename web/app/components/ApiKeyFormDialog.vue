<script setup lang="ts">
import { Plus, Trash2 } from '@lucide/vue';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { apiErrorMessage } from '~/lib/api';
import {
  type ApiKeySummary,
  type CreatedApiKey,
  endOfLocalDay,
  localDateOf,
  MAX_MODEL_ALLOWANCES,
  MAX_REQUEST_RATE,
  MAX_SPEND_LIMIT_USD,
  type ModelAllowanceSummary,
  type ModelChoice,
} from '~/lib/api-keys';
import { MAX_CONCURRENCY_LIMIT } from '~/lib/concurrencyLimit';
import { allowedGroupOptions, type ModelGroup } from '~/lib/modelGroups';
import { modelOptionOf } from '~/lib/routing';
import type { Provider, UpstreamModel } from '~/lib/upstream';

const props = defineProps<{
  apiKey?: ApiKeySummary;
  modelChoices: ModelChoice[] | undefined;
  isLoadingModelChoices: boolean;
}>();
const isOpen = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{
  created: [apiKey: CreatedApiKey];
  updated: [apiKey: ApiKeySummary];
}>();

const { $dashboardApi } = useNuxtApp();
const { data: groups } = useDashboardApi<ModelGroup[]>('/model-groups', {
  key: 'model-groups',
});

const { data: providers } = useDashboardApi<Provider[]>('/providers');
const { data: upstreamModels } = useDashboardApi<UpstreamModel[]>('/upstream-models');

const upstreamExample = computed(() => {
  const slugs = new Map(
    (providers.value ?? [])
      .filter((provider) => provider.isEnabled)
      .map((provider) => [provider.id, provider.slug]),
  );
  const usable = (upstreamModels.value ?? []).filter(
    (model) => model.isEnabled && slugs.has(model.providerId),
  );
  const example = usable.find((model) => model.kind === 'chat') ?? usable[0];
  if (!example) return 'upstream/<provider>/<model>';
  return `upstream/${slugs.get(example.providerId)}/${example.upstreamModelId}`;
});

const name = ref('');
const expiryDate = ref('');
const allowedModelIds = ref<string[]>([]);
const allowedModelGroupIds = ref<string[]>([]);
const directUpstreamAccess = ref(false);
const responseCache = ref(false);
const spendLimit = ref('');
const requestRate = ref('');
const concurrencyLimit = ref('');
const isSaving = ref(false);
const error = ref('');

interface AllowanceRow {
  key: number;
  id: string | null;
  label: string;
  modelIds: string[];
  spendLimit: string;
  requestRate: string;
  concurrencyLimit: string;
}

let nextAllowanceKey = 0;
const allowances = ref<AllowanceRow[]>([]);
const removing = ref<AllowanceRow | null>(null);

const isEdit = computed(() => props.apiKey !== undefined);
const today = new Date().toLocaleDateString('en-CA');

watch(
  isOpen,
  (open) => {
    if (!open) return;
    name.value = props.apiKey?.name ?? '';
    expiryDate.value = localDateOf(props.apiKey?.expiresAt ?? null);
    allowedModelIds.value = props.apiKey?.allowedModels.map((model) => model.id) ?? [];
    allowedModelGroupIds.value = props.apiKey?.allowedModelGroups.map((group) => group.id) ?? [];
    directUpstreamAccess.value = props.apiKey?.directUpstreamAccess ?? false;
    responseCache.value = props.apiKey?.responseCache ?? false;
    spendLimit.value = limitText(props.apiKey?.spendLimit ?? null);
    requestRate.value = limitText(props.apiKey?.requestRate ?? null);
    concurrencyLimit.value = limitText(props.apiKey?.concurrencyLimit ?? null);
    allowances.value = (props.apiKey?.modelAllowances ?? []).map((allowance) => ({
      key: nextAllowanceKey++,
      id: allowance.id,
      label: allowance.label ?? '',
      modelIds: allowance.models.map((model) => model.id),
      spendLimit: limitText(allowance.spendLimit),
      requestRate: limitText(allowance.requestRate),
      concurrencyLimit: limitText(allowance.concurrencyLimit),
    }));
    removing.value = null;
    error.value = '';
  },
  { immediate: true },
);

const modelOptions = computed(() => {
  const options = (props.modelChoices ?? []).map(modelOptionOf);
  const offered = new Set(options.map((option) => option.value));
  const deleted = (props.apiKey?.allowedModels ?? [])
    .filter((model) => !offered.has(model.id))
    .map((model) => ({
      label: model.name ?? 'Deleted Model',
      value: model.id,
    }));
  return [...options, ...deleted];
});

const groupOptions = computed(() =>
  allowedGroupOptions(groups.value, props.apiKey?.allowedModelGroups ?? []),
);

const modelLabels = computed(
  () => new Map(modelOptions.value.map((option) => [option.value, option.label])),
);

const allowedModelNames = computed(() => {
  const names = new Map<string, string | null>();
  for (const model of props.apiKey?.allowedModels ?? []) names.set(model.id, model.name);
  for (const choice of props.modelChoices ?? []) {
    if (!names.has(choice.id)) names.set(choice.id, choice.name);
  }
  return names;
});

const allowanceModelChoices = computed(() =>
  allowedModelIds.value
    .filter((id) => (allowedModelNames.value.get(id) ?? null) !== null)
    .map((id) => ({
      value: id,
      label: modelLabels.value.get(id) ?? allowedModelNames.value.get(id) ?? 'Deleted Model',
    })),
);

function modelLabel(id: string): string {
  return modelLabels.value.get(id) ?? 'Deleted Model';
}

function allowanceModelOptionsFor(row: AllowanceRow) {
  const heldElsewhere = new Set(
    allowances.value.filter((other) => other.key !== row.key).flatMap((other) => other.modelIds),
  );
  const options = allowanceModelChoices.value.filter((option) => !heldElsewhere.has(option.value));
  const offered = new Set(options.map((option) => option.value));
  const held = row.modelIds
    .filter((id) => !offered.has(id))
    .map((id) => ({ value: id, label: modelLabel(id) }));
  return [...options, ...held];
}

const canAddAllowance = computed(
  () => allowances.value.length < MAX_MODEL_ALLOWANCES && allowanceModelChoices.value.length > 0,
);

function addAllowance(): void {
  if (allowances.value.length >= MAX_MODEL_ALLOWANCES) return;
  allowances.value.push({
    key: nextAllowanceKey++,
    id: null,
    label: '',
    modelIds: [],
    spendLimit: '',
    requestRate: '',
    concurrencyLimit: '',
  });
}

function requestRemoveAllowance(row: AllowanceRow): void {
  if (row.id === null) {
    dropAllowance(row);
  } else {
    removing.value = row;
  }
}

function dropAllowance(row: AllowanceRow): void {
  if (row.id !== null) {
    const removed = new Set(row.modelIds);
    allowedModelIds.value = allowedModelIds.value.filter((id) => !removed.has(id));
  }
  allowances.value = allowances.value.filter((other) => other.key !== row.key);
  if (removing.value?.key === row.key) removing.value = null;
}

function allowanceBodyOf(row: AllowanceRow) {
  return {
    label: row.label.trim() === '' ? null : row.label.trim(),
    modelIds: row.modelIds,
    spendLimit: limitValue(row.spendLimit),
    requestRate: limitValue(row.requestRate),
    concurrencyLimit: limitValue(row.concurrencyLimit),
  };
}

function allowancePatchOf(row: AllowanceRow, original: ModelAllowanceSummary) {
  const patch: {
    label?: string | null;
    modelIds?: string[];
    spendLimit?: number | null;
    requestRate?: number | null;
    concurrencyLimit?: number | null;
  } = {};
  const label = row.label.trim() === '' ? null : row.label.trim();
  if (label !== original.label) patch.label = label;
  if (
    !sameIds(
      row.modelIds,
      original.models.map((model) => model.id),
    )
  ) {
    patch.modelIds = row.modelIds;
  }
  if (row.spendLimit !== limitText(original.spendLimit)) {
    patch.spendLimit = limitValue(row.spendLimit);
  }
  if (row.requestRate !== limitText(original.requestRate)) {
    patch.requestRate = limitValue(row.requestRate);
  }
  if (row.concurrencyLimit !== limitText(original.concurrencyLimit)) {
    patch.concurrencyLimit = limitValue(row.concurrencyLimit);
  }
  return patch;
}

const hasAllowanceChanges = computed(() => {
  if (!props.apiKey) return allowances.value.length > 0;
  const original = props.apiKey.modelAllowances;
  if (allowances.value.some((row) => row.id === null)) return true;
  if (original.some((entry) => !allowances.value.some((row) => row.id === entry.id))) return true;
  return allowances.value.some((row) => {
    const entry = original.find((each) => each.id === row.id);
    return entry !== undefined && Object.keys(allowancePatchOf(row, entry)).length > 0;
  });
});

const hasEmptyAllowance = computed(() => allowances.value.some((row) => row.modelIds.length === 0));

function limitText(limit: number | null): string {
  return limit === null ? '' : String(limit);
}

function limitValue(text: string): number | null {
  return text === '' ? null : Number(text);
}

function sameIds(first: string[], second: string[]): boolean {
  return first.length === second.length && first.every((id) => second.includes(id));
}

const changes = computed(() => {
  const original = props.apiKey;
  if (!original) return {};
  const fields: {
    name?: string;
    expiresAt?: string | null;
    allowedModelIds?: string[];
    allowedModelGroupIds?: string[];
    directUpstreamAccess?: boolean;
    responseCache?: boolean;
    spendLimit?: number | null;
    requestRate?: number | null;
    concurrencyLimit?: number | null;
  } = {};
  if (name.value.trim() !== original.name) fields.name = name.value.trim();
  if (expiryDate.value !== localDateOf(original.expiresAt)) {
    fields.expiresAt = expiryDate.value ? endOfLocalDay(expiryDate.value) : null;
  }
  const originalIds = original.allowedModels.map((model) => model.id);
  if (!sameIds(allowedModelIds.value, originalIds)) fields.allowedModelIds = allowedModelIds.value;
  const originalGroupIds = original.allowedModelGroups.map((group) => group.id);
  if (!sameIds(allowedModelGroupIds.value, originalGroupIds)) {
    fields.allowedModelGroupIds = allowedModelGroupIds.value;
  }
  if (directUpstreamAccess.value !== original.directUpstreamAccess) {
    fields.directUpstreamAccess = directUpstreamAccess.value;
  }
  if (responseCache.value !== original.responseCache) fields.responseCache = responseCache.value;
  if (spendLimit.value !== limitText(original.spendLimit)) {
    fields.spendLimit = limitValue(spendLimit.value);
  }
  if (requestRate.value !== limitText(original.requestRate)) {
    fields.requestRate = limitValue(requestRate.value);
  }
  if (concurrencyLimit.value !== limitText(original.concurrencyLimit)) {
    fields.concurrencyLimit = limitValue(concurrencyLimit.value);
  }
  return fields;
});
const hasKeyChanges = computed(() => Object.keys(changes.value).length > 0);
const hasChanges = computed(() => hasKeyChanges.value || hasAllowanceChanges.value);
const isTurningResponseCacheOff = computed(() => changes.value.responseCache === false);

async function deleteRemovedAllowances(apiKeyId: string): Promise<void> {
  const original = props.apiKey?.modelAllowances ?? [];
  for (const entry of original) {
    if (allowances.value.some((row) => row.id === entry.id)) continue;
    await $dashboardApi(`/api-keys/${apiKeyId}/allowances/${entry.id}`, { method: 'DELETE' });
  }
}

async function saveRemainingAllowances(apiKeyId: string): Promise<void> {
  const original = props.apiKey?.modelAllowances ?? [];
  for (const row of allowances.value) {
    if (row.id === null) {
      await $dashboardApi(`/api-keys/${apiKeyId}/allowances`, {
        method: 'POST',
        body: allowanceBodyOf(row),
      });
      continue;
    }
    const entry = original.find((each) => each.id === row.id);
    if (!entry) continue;
    const patch = allowancePatchOf(row, entry);
    if (Object.keys(patch).length === 0) continue;
    await $dashboardApi(`/api-keys/${apiKeyId}/allowances/${row.id}`, {
      method: 'PATCH',
      body: patch,
    });
  }
}

async function submit(): Promise<void> {
  isSaving.value = true;
  error.value = '';
  try {
    if (props.apiKey) {
      const apiKeyId = props.apiKey.id;
      await deleteRemovedAllowances(apiKeyId);
      const updated = hasKeyChanges.value
        ? await $dashboardApi<ApiKeySummary>(`/api-keys/${apiKeyId}`, {
            method: 'PATCH',
            body: changes.value,
          })
        : props.apiKey;
      await saveRemainingAllowances(apiKeyId);
      emit('updated', updated);
    } else {
      const created = await $dashboardApi<CreatedApiKey>('/api-keys', {
        method: 'POST',
        body: {
          name: name.value,
          expiresAt: expiryDate.value ? endOfLocalDay(expiryDate.value) : null,
          allowedModelIds: allowedModelIds.value,
          allowedModelGroupIds: allowedModelGroupIds.value,
          directUpstreamAccess: directUpstreamAccess.value,
          responseCache: responseCache.value,
          spendLimit: limitValue(spendLimit.value),
          requestRate: limitValue(requestRate.value),
          concurrencyLimit: limitValue(concurrencyLimit.value),
          modelAllowances: allowances.value.map(allowanceBodyOf),
        },
      });
      emit('created', created);
    }
  } catch (caught) {
    error.value = apiErrorMessage(
      caught,
      isEdit.value ? "Couldn't save the API Key." : "Couldn't create the API Key.",
    );
  } finally {
    isSaving.value = false;
  }
}
</script>

<template>
  <AppDialog
    v-model:open="isOpen"
    wide
    hide-description
    :title="apiKey ? `Edit ${apiKey.name}` : 'Create API Key'"
    :description="
      apiKey
        ? 'Changes apply to the next request made with this key. The key itself stays the same.'
        : 'One key per client application, so each can be limited, rotated or revoked alone.'
    "
  >
    <form class="form form--full-width-selects" @submit.prevent="submit">
      <div class="form__grid">
        <label class="field"
          ><span class="field__label">Name</span
          ><input
            v-model="name"
            class="text-input"
            type="text"
            maxlength="100"
            placeholder="e.g. Support bot"
            required
        /></label>
        <div class="field">
          <span class="field__label">Expires on</span>
          <AppDateInput v-model="expiryDate" label="Expires on" :min="today" />
        </div>
      </div>
      <div class="form__grid">
        <div class="field">
          <span class="field__label">Allowed Models</span>
          <AppMultiSelect
            v-model="allowedModelIds"
            class="api-key-form__models"
            :options="modelOptions"
            label="Allowed Models"
            placeholder="All Models"
            noun="Models"
            match="all"
            empty-text="No Models yet"
          />
        </div>
        <div class="field">
          <span class="field__label">Allowed Groups</span>
          <AppMultiSelect
            v-model="allowedModelGroupIds"
            :options="groupOptions"
            label="Allowed Groups"
            placeholder="No Groups"
            noun="Groups"
            match="all"
            empty-text="No Groups yet"
          />
        </div>
      </div>
      <div class="form__grid form__grid--thirds">
        <label class="field"
          ><span class="field__label">Spend Limit</span
          ><NumberInput
            v-model="spendLimit"
            class="text-input"
            :min="0"
            :max="MAX_SPEND_LIMIT_USD"
            prefix="$"
            unit-label="US dollars"
            placeholder="No limit"
        /></label>
        <label class="field"
          ><span class="field__label">Request Rate</span
          ><NumberInput
            v-model="requestRate"
            class="text-input"
            whole
            :min="1"
            :max="MAX_REQUEST_RATE"
            suffix="/ min"
            unit-label="requests per minute"
            placeholder="No limit"
        /></label>
        <label class="field"
          ><span class="field__label">Concurrency Limit</span
          ><NumberInput
            v-model="concurrencyLimit"
            class="text-input"
            whole
            :min="1"
            :max="MAX_CONCURRENCY_LIMIT"
            suffix="at once"
            unit-label="requests at once"
            placeholder="No limit"
        /></label>
      </div>
      <fieldset class="allowance-list">
        <legend class="field__label">Model Allowances</legend>
        <p class="form__hint">
          Limits per set of the key's Allowed Models. The key's own limits still cap it as a whole.
        </p>
        <p v-if="!isEdit && allowanceModelChoices.length === 0" class="form__hint">
          List the key's Allowed Models above first: a Model Allowance can only hold Models listed
          there.
        </p>
        <p
          v-else-if="isEdit && allowanceModelChoices.length === 0"
          class="form__hint"
          role="status"
        >
          This key has no explicitly Allowed Models, so it can't hold a Model Allowance.
        </p>
        <div
          v-for="(row, index) in allowances"
          :key="row.key"
          class="allowance-list__row"
          :data-allowance="row.id ?? 'new'"
        >
          <div class="allowance-list__head">
            <span class="field__label">Model Allowance {{ index + 1 }}</span>
            <button
              v-if="removing?.key !== row.key"
              class="button button--quiet"
              type="button"
              :aria-label="`Remove Model Allowance ${index + 1}`"
              @click="requestRemoveAllowance(row)"
            >
              <Trash2 :size="14" /> Remove
            </button>
          </div>
          <div v-if="removing?.key === row.key" class="allowance-list__confirm" role="alert">
            <p>
              Deleting this Model Allowance removes its Models from the key, so the key can no
              longer call them. To keep them, add them back to Allowed Models.
            </p>
            <div class="dialog__actions">
              <button class="button" type="button" @click="removing = null">Cancel</button>
              <button class="button button--danger" type="button" @click="dropAllowance(row)">
                Delete Model Allowance
              </button>
            </div>
          </div>
          <template v-else>
            <div class="form__grid form__grid--thirds">
              <label class="field"
                ><span class="field__label">Label</span
                ><input
                  v-model="row.label"
                  class="text-input"
                  type="text"
                  maxlength="100"
                  placeholder="e.g. Package B - DeepSeek"
              /></label>
              <div class="field">
                <span class="field__label">Models</span>
                <AppMultiSelect
                  v-model="row.modelIds"
                  :options="allowanceModelOptionsFor(row)"
                  :label="`Models of Model Allowance ${index + 1}`"
                  placeholder="No Models"
                  noun="Models"
                  match="all"
                  empty-text="No Allowed Models left"
                />
              </div>
              <label class="field"
                ><span class="field__label">Spend Limit</span
                ><NumberInput
                  v-model="row.spendLimit"
                  class="text-input"
                  :min="0"
                  :max="MAX_SPEND_LIMIT_USD"
                  prefix="$"
                  unit-label="US dollars"
                  placeholder="No limit"
              /></label>
            </div>
            <div class="form__grid form__grid--thirds">
              <label class="field"
                ><span class="field__label">Request Rate</span
                ><NumberInput
                  v-model="row.requestRate"
                  class="text-input"
                  whole
                  :min="1"
                  :max="MAX_REQUEST_RATE"
                  suffix="/ min"
                  unit-label="requests per minute"
                  placeholder="No limit"
              /></label>
              <label class="field"
                ><span class="field__label">Concurrency Limit</span
                ><NumberInput
                  v-model="row.concurrencyLimit"
                  class="text-input"
                  whole
                  :min="1"
                  :max="MAX_CONCURRENCY_LIMIT"
                  suffix="at once"
                  unit-label="requests at once"
                  placeholder="No limit"
              /></label>
            </div>
            <p v-if="row.modelIds.length === 0" class="form__hint" role="status">
              Pick at least one Model.
            </p>
          </template>
        </div>
        <button
          class="button button--quiet justify-self-start"
          type="button"
          :disabled="!canAddAllowance"
          @click="addAllowance"
        >
          <Plus :size="14" /> Add Model Allowance
        </button>
        <p v-if="allowances.length >= MAX_MODEL_ALLOWANCES" class="form__hint">
          A key can have at most {{ MAX_MODEL_ALLOWANCES }} Model Allowances.
        </p>
      </fieldset>
      <div class="form__options">
        <TooltipProvider :delay-duration="100">
          <Tooltip>
            <TooltipTrigger as-child>
              <label class="check-field justify-self-start"
                ><input v-model="directUpstreamAccess" type="checkbox" /> Direct Upstream
                Access</label
              >
            </TooltipTrigger>
            <TooltipContent side="top" align="start">
              Call as <code>{{ upstreamExample }}</code>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <div class="form__option">
          <label class="check-field justify-self-start"
            ><input
              v-model="responseCache"
              type="checkbox"
              aria-describedby="response-cache-help"
            />
            Response Cache</label
          >
          <p id="response-cache-help" class="form__hint">
            Answers exact repeats of a non-streamed chat request from a cache the gateway can't
            read. Useful for evals and retries; leave off for agents and chat.
          </p>
          <p v-if="isTurningResponseCacheOff" class="form__hint" role="status">
            Saving clears every answer kept for this key.
          </p>
        </div>
      </div>
      <p v-if="error" class="form__error" role="alert">{{ error }}</p>
      <div class="dialog__actions">
        <button class="button" type="button" @click="isOpen = false">Cancel</button>
        <button
          class="button button--primary"
          type="submit"
          :disabled="
            isSaving || isLoadingModelChoices || hasEmptyAllowance || (isEdit && !hasChanges)
          "
        >
          {{ apiKey ? 'Save changes' : 'Create API Key' }}
        </button>
      </div>
    </form>
  </AppDialog>
</template>
