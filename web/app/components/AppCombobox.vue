<script setup lang="ts" generic="Option extends ComboboxOption">
import { useDebounceFn } from '@vueuse/core';
import { Check, ChevronDown, Search } from '@lucide/vue';
import type { ComboboxOption } from '~/lib/combobox';
import {
  ListboxContent,
  ListboxFilter,
  ListboxItem,
  ListboxItemIndicator,
  ListboxRoot,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui';

const SEARCH_DEBOUNCE_MS = 200;
const MENU_OFFSET = 5;
const VIEWPORT_MARGIN = 12;

const props = withDefaults(
  defineProps<{
    modelValue: string;
    label: string;
    search: (query: string) => Promise<Option[]>;
    placeholder?: string;
    searchPlaceholder?: string;
    emptyText?: string;
  }>(),
  {
    placeholder: 'Select an option',
    searchPlaceholder: 'Search…',
    emptyText: 'No options yet',
  },
);
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
defineSlots<{ 'option-badge'?: (props: { option: Option }) => unknown }>();

const open = ref(false);
const query = ref('');
const options = shallowRef<Option[]>([]);
const selected = ref<ComboboxOption | null>(null);
const isLoading = ref(false);
const loadError = ref('');
const listbox = useTemplateRef('listbox');
const listId = useId();

let requestSequence = 0;

const debouncedSearch = useDebounceFn(
  (searchText: string) => loadOptions(searchText),
  SEARCH_DEBOUNCE_MS,
);

watch(query, (searchText) => {
  if (!open.value) return;
  debouncedSearch(searchText);
});

watch(
  () => props.modelValue,
  (value) => {
    if (value === '') selected.value = null;
  },
);

async function loadOptions(searchText: string): Promise<void> {
  const sequence = ++requestSequence;
  isLoading.value = true;
  loadError.value = '';
  try {
    const found = await props.search(searchText);
    if (sequence !== requestSequence) return;
    options.value = found;
  } catch {
    if (sequence !== requestSequence) return;
    options.value = [];
    loadError.value = "Couldn't load the options.";
  } finally {
    if (sequence === requestSequence) isLoading.value = false;
  }
}

function handleOpenChange(isOpen: boolean): void {
  open.value = isOpen;
  if (isOpen) {
    void loadOptions('');
    return;
  }
  query.value = '';
  requestSequence++;
  isLoading.value = false;
}

function handleOpenAutoFocus(event: Event): void {
  event.preventDefault();
}

function handleSelect(value: unknown): void {
  const option = options.value.find((each) => each.value === value);
  if (!option) return;
  selected.value = option;
  emit('update:modelValue', option.value);
  handleOpenChange(false);
}
</script>

<template>
  <div class="app-select">
    <PopoverRoot :open="open" @update:open="handleOpenChange">
      <PopoverTrigger as-child>
        <button
          type="button"
          class="select-control select-control--custom"
          :aria-label="label"
          aria-haspopup="listbox"
        >
          <span class="select-control__value">{{ selected?.label ?? placeholder }}</span>
          <span class="select-control__chevron"><ChevronDown :size="14" /></span>
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          class="app-select-content app-select-content--searchable"
          side="bottom"
          align="start"
          :side-offset="MENU_OFFSET"
          :collision-padding="VIEWPORT_MARGIN"
          @open-auto-focus="handleOpenAutoFocus"
        >
          <ListboxRoot
            ref="listbox"
            class="app-select-listbox"
            :model-value="modelValue"
            selection-behavior="replace"
            highlight-on-hover
            @update:model-value="handleSelect"
          >
            <label class="app-select-search">
              <Search :size="13" aria-hidden="true" />
              <ListboxFilter
                v-model="query"
                auto-focus
                role="combobox"
                aria-autocomplete="list"
                :aria-expanded="true"
                :aria-controls="listId"
                :aria-label="`Search ${label}`"
                :placeholder="searchPlaceholder"
                spellcheck="false"
                autocomplete="off"
              />
              <span v-if="isLoading" class="spinner" aria-hidden="true" />
            </label>
            <ListboxContent :id="listId" class="app-select-options" :aria-label="label">
              <ListboxItem
                v-for="option in options"
                :key="option.value"
                :value="option.value"
                class="app-select-item"
              >
                <span class="app-select-item__content">
                  <span v-if="option.note" class="app-select-item__text">
                    <span class="app-select-item__label">{{ option.label }}</span>
                    <code class="app-select-item__note">{{ option.note }}</code>
                  </span>
                  <span v-else class="app-select-item__label">{{ option.label }}</span>
                  <slot name="option-badge" :option="option" />
                </span>
                <ListboxItemIndicator as-child>
                  <Check class="app-select-item__indicator" :size="14" />
                </ListboxItemIndicator>
              </ListboxItem>
              <p v-if="loadError" class="app-select-empty" role="alert">{{ loadError }}</p>
              <p v-else-if="!isLoading && options.length === 0" class="app-select-empty">
                {{ emptyText }}
              </p>
            </ListboxContent>
          </ListboxRoot>
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>
  </div>
</template>
