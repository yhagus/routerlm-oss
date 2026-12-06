<script setup lang="ts">
import { Plus, Trash2 } from '@lucide/vue';
import { apiErrorMessage } from '~/lib/api';
import {
  type ApiKeySummary,
  MAX_MODEL_ALLOWANCES,
  MAX_REQUEST_RATE,
  MAX_SPEND_LIMIT_USD,
  type ModelAllowanceSummary,
  type ModelChoice,
} from '~/lib/api-keys';
import { MAX_CONCURRENCY_LIMIT } from '~/lib/concurrencyLimit';
import { modelOptionOf } from '~/lib/routing';

const props = defineProps<{ apiKey: ApiKeySummary; modelChoices: ModelChoice[] | undefined }>();
const isOpen = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{
  saved: [];
  chooseModels: [];
  keyUpdated: [apiKey: ApiKeySummary];
}>();

const { $dashboardApi } = useNuxtApp();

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
const isSaving = ref(false);
const error = ref('');
const addToAllowedModels = ref(false);
const isListingModels = ref(false);

watch(
  isOpen,
  (open) => {
    if (!open) return;
    allowances.value = props.apiKey.modelAllowances.map((allowance) => ({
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
    addToAllowedModels.value = false;
  },
  { immediate: true },
);

const isEveryModel = computed(
  () => props.apiKey.allowedModels.length === 0 && props.apiKey.allowedModelGroups.length === 0,
);

const canAddToAllowedModels = computed(
  () =>
    !isEveryModel.value &&
    (props.modelChoices ?? []).some((model) => !allowedModelIds.value.has(model.id)),
);

const canListEveryModel = computed(
  () => isEveryModel.value && (props.modelChoices ?? []).length > 0,
);

async function listEveryModel(): Promise<void> {
  isListingModels.value = true;
  error.value = '';
  try {
    const updated = await $dashboardApi<ApiKeySummary>(`/api-keys/${props.apiKey.id}`, {
      method: 'PATCH',
      body: { allowedModelIds: (props.modelChoices ?? []).map((model) => model.id) },
    });
    emit('keyUpdated', updated);
  } catch (caught) {
    error.value = apiErrorMessage(caught, "Couldn't list the key's Models.");
  } finally {
    isListingModels.value = false;
  }
}

const allowedModelIds = computed(
  () => new Set(props.apiKey.allowedModels.map((model) => model.id)),
);

watch(addToAllowedModels, (adding) => {
  if (adding) return;
  for (const row of allowances.value) {
    const original = props.apiKey.modelAllowances.find((entry) => entry.id === row.id);
    const originalIds = new Set(original?.models.map((model) => model.id) ?? []);
    row.modelIds = row.modelIds.filter(
      (id) => allowedModelIds.value.has(id) || originalIds.has(id),
    );
  }
});

const modelLabels = computed(
  () =>
    new Map(props.apiKey.allowedModels.map((model) => [model.id, model.name ?? 'Deleted Model'])),
);

const allowanceModelChoices = computed(() => {
  const allowed = props.apiKey.allowedModels.flatMap((model) =>
    model.name === null ? [] : [{ value: model.id, label: model.name }],
  );
  if (!addToAllowedModels.value) return allowed;
  const others = (props.modelChoices ?? [])
    .filter((model) => !allowedModelIds.value.has(model.id))
    .map(modelOptionOf);
  return [...allowed, ...others];
});

const availableModelCount = computed(() => {
  const held = new Set(allowances.value.flatMap((row) => row.modelIds));
  return allowanceModelChoices.value.filter((option) => !held.has(option.value)).length;
});

const hasEmptyAllowance = computed(() => allowances.value.some((row) => row.modelIds.length === 0));

const canAddAllowance = computed(
  () =>
    allowances.value.length < MAX_MODEL_ALLOWANCES &&
    !hasEmptyAllowance.value &&
    availableModelCount.value > 0,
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

function addAllowance(): void {
  if (!canAddAllowance.value) return;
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
    ...(addToAllowedModels.value ? { addToAllowedModels: true } : {}),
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

const hasChanges = computed(() => {
  const original = props.apiKey.modelAllowances;
  if (allowances.value.some((row) => row.id === null)) return true;
  if (original.some((entry) => !allowances.value.some((row) => row.id === entry.id))) return true;
  return allowances.value.some((row) => {
    const entry = original.find((each) => each.id === row.id);
    return entry !== undefined && Object.keys(allowancePatchOf(row, entry)).length > 0;
  });
});

function limitText(limit: number | null): string {
  return limit === null ? '' : String(limit);
}

function limitValue(text: string): number | null {
  return text === '' ? null : Number(text);
}

function sameIds(first: string[], second: string[]): boolean {
  return first.length === second.length && first.every((id) => second.includes(id));
}

async function deleteRemovedAllowances(): Promise<void> {
  for (const entry of props.apiKey.modelAllowances) {
    if (allowances.value.some((row) => row.id === entry.id)) continue;
    await $dashboardApi(`/api-keys/${props.apiKey.id}/allowances/${entry.id}`, {
      method: 'DELETE',
    });
  }
}

async function saveRemainingAllowances(): Promise<void> {
  for (const row of allowances.value) {
    if (row.id === null) {
      await $dashboardApi(`/api-keys/${props.apiKey.id}/allowances`, {
        method: 'POST',
        body: allowanceBodyOf(row),
      });
      continue;
    }
    const entry = props.apiKey.modelAllowances.find((each) => each.id === row.id);
    if (!entry) continue;
    const patch = allowancePatchOf(row, entry);
    if (Object.keys(patch).length === 0) continue;
    const isAdding = addToAllowedModels.value && patch.modelIds !== undefined;
    await $dashboardApi(`/api-keys/${props.apiKey.id}/allowances/${row.id}`, {
      method: 'PATCH',
      body: isAdding ? { ...patch, addToAllowedModels: true } : patch,
    });
  }
}

async function submit(): Promise<void> {
  isSaving.value = true;
  error.value = '';
  try {
    await deleteRemovedAllowances();
    await saveRemainingAllowances();
    emit('saved');
  } catch (caught) {
    error.value = apiErrorMessage(caught, "Couldn't save the Model Allowances.");
  } finally {
    isSaving.value = false;
  }
}
</script>

<template>
  <AppDialog
    v-model:open="isOpen"
    extra-wide
    hide-description
    title="Model Allowances"
    :description="`Limits for a set of ${apiKey.name}'s Allowed Models. The key's own limits still cap it as a whole.`"
  >
    <form class="form" @submit.prevent="submit">
      <p class="form__hint">
        Each Model can sit in only one Model Allowance. Removing one takes its Models off the key.
      </p>
      <label v-if="canAddToAllowedModels" class="check-field justify-self-start"
        ><input v-model="addToAllowedModels" type="checkbox" /> Also allow Models the key doesn't
        list yet</label
      >
      <p v-if="addToAllowedModels" class="form__hint" role="status">
        Saving adds the picked Models to the key's Allowed Models.
      </p>
      <p v-if="canListEveryModel" class="form__hint">
        This key is allowed every Model, so a Model Allowance has nothing to take back when it is
        removed. List every current Model on the key first; the key then stops getting new Models on
        its own.
      </p>
      <p
        v-else-if="allowances.length === 0 && allowanceModelChoices.length === 0"
        class="form__hint"
      >
        Model Allowances only apply to explicitly Allowed Models. Choose the key's Allowed Models
        first.
      </p>
      <div class="allowance-list">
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
            <div class="form__grid">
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
            </div>
            <div class="form__grid form__grid--thirds">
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
        <div v-if="canListEveryModel" class="dialog__actions justify-self-start">
          <button
            class="button button--primary"
            type="button"
            :disabled="isListingModels"
            @click="listEveryModel"
          >
            List every current Model
          </button>
          <button class="button" type="button" @click="emit('chooseModels')">
            Choose Allowed Models
          </button>
        </div>
        <button
          v-else-if="allowanceModelChoices.length === 0"
          class="button button--primary justify-self-start"
          type="button"
          @click="emit('chooseModels')"
        >
          Choose Allowed Models
        </button>
        <button
          v-else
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
        <p v-else-if="allowances.length > 0 && availableModelCount === 0" class="form__hint">
          Every explicitly Allowed Model already sits in a Model Allowance.
        </p>
      </div>
      <p v-if="error" class="form__error" role="alert">{{ error }}</p>
      <div class="dialog__actions">
        <button class="button" type="button" @click="isOpen = false">Cancel</button>
        <button
          class="button button--primary"
          type="submit"
          :disabled="isSaving || !hasChanges || hasEmptyAllowance"
        >
          Save changes
        </button>
      </div>
    </form>
  </AppDialog>
</template>
