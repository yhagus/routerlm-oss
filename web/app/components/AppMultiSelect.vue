<script setup lang="ts" generic="Value extends string">
import { Check, ChevronDown, Search } from '@lucide/vue';
import {
  ListboxContent,
  ListboxFilter,
  ListboxItem,
  ListboxRoot,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui';
import type { ListFilterMode } from '~/lib/activeFilters';

type SelectOption = { label: string; value: Value; note?: string };

const MODE_OPTIONS: { label: string; value: ListFilterMode }[] = [
  { label: 'is', value: 'is' },
  { label: 'is not', value: 'isNot' },
];
const MAX_NAMED_PICKS = 2;
const MENU_OFFSET = 5;
const VIEWPORT_MARGIN = 12;
const ALL_ROW_VALUE = 'all-row';

const props = withDefaults(
  defineProps<{
    modelValue: Value[];
    options: SelectOption[];
    label: string;
    placeholder: string;
    noun: string;
    match?: 'any' | 'all';
    searchable?: boolean;
    emptyText?: string;
    allLabel?: string;
    isAllPicked?: boolean;
  }>(),
  { match: 'any', allLabel: undefined, isAllPicked: false },
);
const emit = defineEmits<{ 'update:modelValue': [value: Value[]]; pickAll: [] }>();
const mode = defineModel<ListFilterMode>('mode');

const open = ref(false);
const listbox = useTemplateRef('listbox');

const search = ref('');
const listId = useId();
const filteredOptions = computed(() => {
  const term = search.value.trim().toLowerCase();
  return term
    ? props.options.filter((option) => option.label.toLowerCase().includes(term))
    : props.options;
});
watch(open, () => {
  search.value = '';
});
const hasPicks = computed(() => props.modelValue.length > 0);
const pickedLabels = computed(() =>
  props.options.filter((option) => isPicked(option)).map((option) => option.label),
);
const listboxValue = computed<string[]>(() =>
  props.isAllPicked ? [...props.modelValue, ALL_ROW_VALUE] : props.modelValue,
);
const isExcludable = computed(() => mode.value !== undefined);
const isExcluding = computed(() => mode.value === 'isNot');
const summary = computed(() => {
  const count = pickedLabels.value.length;
  if (count === 0) return props.placeholder;
  if (count <= MAX_NAMED_PICKS) {
    const names = pickedLabels.value.join(', ');
    return isExcluding.value ? `Not: ${names}` : names;
  }
  return isExcluding.value ? `Not ${count} ${props.noun}` : `${count} ${props.noun}`;
});

function isPicked(option: SelectOption): boolean {
  return props.modelValue.includes(option.value);
}

function handlePicksChange(picked: unknown): void {
  const pickedValues: unknown[] = Array.isArray(picked) ? picked : [];
  if (props.allLabel !== undefined && !props.isAllPicked && pickedValues.includes(ALL_ROW_VALUE)) {
    emit('pickAll');
    return;
  }
  const next = props.options
    .filter((option) => pickedValues.includes(option.value))
    .map((option) => option.value);
  const isEveryOptionPicked = props.options.length > 1 && next.length === props.options.length;
  const isNoFilter = props.match === 'any' && !isExcluding.value && isEveryOptionPicked;
  emit('update:modelValue', isNoFilter ? [] : next);
}

function clearPicks(): void {
  emit('update:modelValue', []);
  void listbox.value?.highlightSelected();
}

function handleOpenAutoFocus(event: Event): void {
  event.preventDefault();
  if (!props.searchable) void listbox.value?.highlightSelected();
}

function handleTriggerArrowKey(event: KeyboardEvent): void {
  event.preventDefault();
  open.value = true;
}
</script>

<template>
  <div class="app-select">
    <PopoverRoot v-model:open="open">
      <PopoverTrigger as-child>
        <button
          type="button"
          class="select-control select-control--custom"
          :aria-label="`${label}: ${summary}`"
          :title="pickedLabels.length > MAX_NAMED_PICKS ? pickedLabels.join(', ') : undefined"
          aria-haspopup="listbox"
          @keydown.down.up="handleTriggerArrowKey"
        >
          <span class="select-control__value">{{ summary }}</span>
          <span class="select-control__chevron"><ChevronDown :size="14" /></span>
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          class="app-select-content app-select-content--multi"
          :class="{ 'app-select-content--searchable': searchable }"
          side="bottom"
          align="start"
          :side-offset="MENU_OFFSET"
          :collision-padding="VIEWPORT_MARGIN"
          @open-auto-focus="handleOpenAutoFocus"
        >
          <div
            v-if="isExcludable"
            class="segmented app-select-mode"
            role="group"
            :aria-label="`${label} match`"
          >
            <button
              v-for="option in MODE_OPTIONS"
              :key="option.value"
              type="button"
              class="segmented__option"
              :aria-pressed="mode === option.value"
              @click="mode = option.value"
            >
              {{ option.label }}
            </button>
          </div>
          <ListboxRoot
            class="app-select-listbox"
            ref="listbox"
            :model-value="listboxValue"
            multiple
            highlight-on-hover
            @update:model-value="handlePicksChange"
          >
            <label v-if="searchable" class="app-select-search">
              <Search :size="13" aria-hidden="true" />
              <ListboxFilter
                v-model="search"
                auto-focus
                role="combobox"
                aria-autocomplete="list"
                :aria-expanded="true"
                :aria-controls="listId"
                :aria-label="'Search ' + noun"
                :placeholder="'Search ' + noun"
                spellcheck="false"
                autocomplete="off"
              />
            </label>
            <ListboxContent :id="listId" class="app-select-options" :aria-label="label">
              <ListboxItem
                v-if="allLabel !== undefined"
                :value="ALL_ROW_VALUE"
                class="app-select-item app-select-item--multi app-select-item--all"
              >
                <span
                  class="app-select-check app-select-check--radio"
                  :class="{ 'app-select-check--on': isAllPicked }"
                >
                  <Check v-if="isAllPicked" :size="11" :stroke-width="3" aria-hidden="true" />
                </span>
                <span class="app-select-item__label">{{ allLabel }}</span>
              </ListboxItem>
              <ListboxItem
                v-for="option in filteredOptions"
                :key="option.value"
                :value="option.value"
                class="app-select-item app-select-item--multi"
              >
                <span
                  class="app-select-check"
                  :class="{ 'app-select-check--on': isPicked(option) }"
                >
                  <Check v-if="isPicked(option)" :size="11" :stroke-width="3" aria-hidden="true" />
                </span>
                <span v-if="option.note" class="app-select-item__text">
                  <span class="app-select-item__label">{{ option.label }}</span>
                  <code class="app-select-item__note">{{ option.note }}</code>
                </span>
                <span v-else class="app-select-item__label">{{ option.label }}</span>
              </ListboxItem>
              <p v-if="filteredOptions.length === 0" class="app-select-empty">
                {{ emptyText ?? `No ${noun} yet` }}
              </p>
            </ListboxContent>
          </ListboxRoot>
          <button
            v-if="hasPicks"
            type="button"
            class="app-select-item app-select-clear"
            @click="clearPicks"
          >
            Clear
          </button>
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>
  </div>
</template>
