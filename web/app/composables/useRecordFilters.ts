import type { RecordedIntegration } from '~/lib/integrations';
import {
  isApiKeyChoice,
  isUuid,
  missingOptions,
  PLAYGROUND,
  QUOTA_WARM_UP,
} from '~/lib/queryFilters';
import { modelOptionOf } from '~/lib/routing';

export function useRecordFilters(
  users: ReturnType<typeof useUserFilter>,
  shownRecords: () => readonly RecordedIntegration[],
) {
  const choices = useFilterChoices(users);
  const { modelChoices, apiKeys, integrations } = choices;
  const owners = useOwnerFilters(shownRecords, integrations);
  const { integrationFilter } = owners;
  const modelFilter = useQueryList('model', { isValid: isUuid });
  const apiKeyFilter = useQueryList('key', {
    isValid: isApiKeyChoice,
    order: [PLAYGROUND, QUOTA_WARM_UP],
  });
  const modelOptions = computed(() => {
    const known = (modelChoices.value ?? []).map((model) => {
      const option = modelOptionOf(model);
      return { ...option, label: users.named({ userId: model.userId, name: option.label }) };
    });
    return [...known, ...missingOptions(modelFilter.value, known)];
  });
  const apiKeyOptions = computed(() => {
    const known = [
      { value: PLAYGROUND, label: 'Playground' },
      { value: QUOTA_WARM_UP, label: 'Quota Warm-up' },
      ...(apiKeys.value ?? []).map((apiKey) => ({ value: apiKey.id, label: users.named(apiKey) })),
    ];
    return [...known, ...missingOptions(apiKeyFilter.value, known)];
  });
  users.onChange((includes) => {
    modelFilter.value = modelFilter.value.filter((id) =>
      modelChoices.value.some((model) => model.id === id && includes(model.userId)),
    );
    apiKeyFilter.value = apiKeyFilter.value.filter(
      (id) => !isUuid(id) || apiKeys.value.some((key) => key.id === id && includes(key.userId)),
    );
    integrationFilter.value = integrationFilter.value.filter((id) =>
      integrations.value.some((item) => item.id === id && includes(item.userId)),
    );
  });
  return { ...owners, ...choices, modelFilter, apiKeyFilter, modelOptions, apiKeyOptions };
}
