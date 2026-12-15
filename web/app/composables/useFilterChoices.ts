interface Choice {
  id: string;
  userId: string;
  name: string;
}

interface FilterChoices {
  models: (Choice & { displayName: string | null })[];
  keys: Choice[];
  allowances: { id: string; label: string | null; apiKeyId: string }[];
  integrations: Choice[];
  accounts: (Choice & { providerId: string })[];
  providers: {
    id: string;
    userId: string | null;
    name: string;
    logo: string | null;
    endpoints: { kind: string; baseUrl: string }[];
  }[];
}

export function useFilterChoices(users: ReturnType<typeof useUserFilter>) {
  const { data, error } = useDashboardApi<FilterChoices>(
    '/usage/filter-choices',
    users.request('choices'),
  );
  const modelChoices = computed(() => data.value?.models ?? []);
  const apiKeys = computed(() => data.value?.keys ?? []);
  const providers = computed(() => data.value?.providers ?? []);
  const providerAccounts = computed(() => data.value?.accounts ?? []);
  const integrations = computed(
    () =>
      data.value?.integrations.map((item) => ({
        id: item.id,
        name: users.named(item),
        userId: item.userId,
      })) ?? [],
  );
  const allowances = computed(() => {
    const keys = new Map(apiKeys.value.map((key) => [key.id, key]));
    return (data.value?.allowances ?? []).map((item) => {
      const key = keys.get(item.apiKeyId);
      return {
        value: item.id,
        userId: key?.userId,
        label:
          (item.label ?? 'Unnamed Model Allowance') +
          ' · ' +
          (key ? users.named(key) : 'Deleted API Key'),
      };
    });
  });
  return { modelChoices, apiKeys, providers, providerAccounts, integrations, allowances, error };
}
