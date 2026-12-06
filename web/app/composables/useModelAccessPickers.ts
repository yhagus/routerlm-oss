import { computed, type ComputedRef, type Ref } from 'vue';

export interface ModelAccessPickers {
  isEveryModel: ComputedRef<boolean>;
  modelsPlaceholder: ComputedRef<string>;
  groupsPlaceholder: ComputedRef<string>;
  allowEveryModel: () => void;
}

export function useModelAccessPickers(
  allowedModelIds: Ref<string[]>,
  allowedModelGroupIds: Ref<string[]>,
): ModelAccessPickers {
  const isEveryModel = computed(
    () => allowedModelIds.value.length === 0 && allowedModelGroupIds.value.length === 0,
  );
  const modelsPlaceholder = computed(() => (isEveryModel.value ? 'All Models' : 'No extra Models'));
  const groupsPlaceholder = computed(() => (isEveryModel.value ? 'All Groups' : 'No Groups'));

  function allowEveryModel(): void {
    if (allowedModelIds.value.length > 0) allowedModelIds.value = [];
    if (allowedModelGroupIds.value.length > 0) allowedModelGroupIds.value = [];
  }

  return { isEveryModel, modelsPlaceholder, groupsPlaceholder, allowEveryModel };
}
