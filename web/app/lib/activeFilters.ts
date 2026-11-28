import type { WritableComputedRef } from 'vue';

export interface ActiveFilter {
  key: string;
  group: string;
  label: string;
  remove: () => void;
}

export type ListFilterMode = 'is' | 'isNot';

interface FilterOption<Value extends string> {
  label: string;
  value: Value;
}

export function listFilterTokens<Value extends string>(
  group: string,
  list: WritableComputedRef<Value[]>,
  options: readonly FilterOption<Value>[],
  mode: ListFilterMode = 'is',
): ActiveFilter[] {
  return list.value.map((value) => ({
    key: `${group}:${value}`,
    group: mode === 'isNot' ? `${group} is not` : group,
    label: options.find((option) => option.value === value)?.label ?? value,
    remove: () => {
      list.value = list.value.filter((each) => each !== value);
    },
  }));
}

export function searchFilterTokens(search: WritableComputedRef<string>): ActiveFilter[] {
  const text = search.value.trim();
  if (!text) return [];
  return [
    {
      key: 'search',
      group: 'Search',
      label: text,
      remove: () => {
        search.value = '';
      },
    },
  ];
}

export function textFilterTokens(group: string, text: WritableComputedRef<string>): ActiveFilter[] {
  if (text.value === '') return [];
  return [
    {
      key: group,
      group,
      label: text.value,
      remove: () => {
        text.value = '';
      },
    },
  ];
}

export function choiceFilterTokens<Value extends string>(
  group: string,
  choice: WritableComputedRef<Value | ''>,
  options: readonly FilterOption<Value>[],
): ActiveFilter[] {
  const picked = choice.value;
  if (picked === '') return [];
  return [
    {
      key: group,
      group,
      label: options.find((option) => option.value === picked)?.label ?? picked,
      remove: () => {
        choice.value = '';
      },
    },
  ];
}
