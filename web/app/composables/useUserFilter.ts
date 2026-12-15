import { isUuid } from '~/lib/queryFilters';
import type { DirectoryUser } from '~/lib/users';
import { pathInWorkspace, workspaceUserIdOf, WORKSPACE_SCOPE_HEADER } from '~/lib/workspaceScope';

type SelectionChange = (includes: (userId: string | null) => boolean, combined: boolean) => void;

const HEADER = 'X-Workspace-Users';

export function useUserFilter(
  pageName: 'usage' | 'error-captures' | 'models' | 'groups' | 'affinities' | 'waiting-requests',
) {
  const route = useRoute();
  const current = useCurrentUser();
  const maintainer = useIsMaintainer();
  const workspace = computed(() => workspaceUserIdOf(route));
  const enabled = computed(() => maintainer.value && !workspace.value);
  const fallback = pageName === 'usage' ? 'all' : 'self';
  const history = pageName === 'usage' || pageName === 'error-captures';
  const page = useQueryPage();
  const filter = useQueryParam<string>('user', {
    default: fallback,
    invalid: 'none',
    isValid: anyText,
  });
  const { data, error } = useDashboardApi<DirectoryUser[]>('/users', {
    key: () => 'filter-users-' + current.value?.id,
    immediate: enabled.value,
    workspaceUserId: null,
    watch: false,
  });
  const directory = computed(() => new Map((data.value ?? []).map((user) => [user.id, user])));
  function label(id: string | null) {
    if (!id) return 'Unknown User';
    const user = directory.value.get(id);
    if (!user) return data.value ? 'Deleted User' : '…';
    return user.brandName ? user.brandName + ' · ' + user.email : user.email;
  }
  const options = computed(() => [
    { value: 'self', label: 'Self' },
    { value: 'all', label: 'All Users' },
    ...(data.value ?? []).map((user) => ({ value: user.id, label: label(user.id) })),
    ...(history
      ? [
          { value: 'deleted', label: 'Deleted Users' },
          { value: 'unknown', label: 'Unknown User' },
        ]
      : []),
  ]);
  const changes: SelectionChange[] = [];
  function onChange(change: SelectionChange) {
    changes.push(change);
  }
  const selection = computed({
    get: () => filter.value.split(','),
    set: (next: string[]) => {
      const added = next.find((id) => !selection.value.includes(id));
      const ids = next.filter((id) => id !== 'self' && id !== 'all');
      const target = added === 'self' || added === 'all' ? added : ids.join(',') || fallback;
      if (filter.value === target) return;
      const includes = (id: string | null) => {
        if (id === null || target === 'all') return true;
        return target === 'self' ? id === current.value?.id : ids.includes(id);
      };
      for (const change of changes) change(includes, target === 'all' || target.includes(','));
      filter.value = target;
      page.value = 1;
    },
  });
  const valid = computed(() =>
    selection.value.filter(
      (id) =>
        (!data.value && isUuid(id)) ||
        directory.value.has(id) ||
        (history && (id === 'deleted' || id === 'unknown')),
    ),
  );
  const scope = computed(() => {
    if (!enabled.value || filter.value === 'self') return '';
    if (filter.value === 'all') return 'all';
    return valid.value.join(',') || 'none';
  });
  const warning = computed(() => {
    if (!enabled.value) return '';
    if (error.value) return 'Could not load Users. Refresh to try again.';
    if (
      !data.value ||
      !scope.value ||
      scope.value === 'all' ||
      selection.value.length === valid.value.length
    )
      return '';
    return valid.value.length
      ? 'Some Users are unavailable. Showing the remaining selection.'
      : 'No selected Users are available. Change or reset the User filter.';
  });
  const showOwner = computed(() => enabled.value && filter.value !== 'self');
  const combined = computed(() => scope.value === 'all' || valid.value.length > 1);
  const owners = computed(() =>
    (data.value ?? [])
      .filter((user) => scope.value === 'all' || valid.value.includes(user.id))
      .map((user) => ({ value: user.id, label: label(user.id) })),
  );
  const owner = ref('');
  function startCreate() {
    owner.value = combined.value ? '' : (valid.value[0] ?? '');
  }
  function reset() {
    selection.value = [fallback];
  }
  const tokens = computed(() =>
    !enabled.value || filter.value === fallback
      ? []
      : [
          {
            key: 'user',
            group: 'User',
            label:
              options.value
                .filter((item) => selection.value.includes(item.value))
                .map((item) => item.label)
                .join(', ') || 'Unavailable',
            remove: reset,
          },
        ],
  );
  function request(key: string) {
    return {
      key: () => [pageName, key, current.value?.id, scope.value].join(':'),
      headers: computed((): Record<string, string> =>
        scope.value ? { [HEADER]: scope.value } : {},
      ),
    };
  }
  function path(id: string | null, target: string) {
    if (!showOwner.value || id === current.value?.id)
      return pathInWorkspace(workspace.value, target);
    if (id && (!data.value || directory.value.has(id))) return pathInWorkspace(id, target);
    return target + '?user=' + (id ? 'deleted' : 'unknown');
  }
  function writeHeaders(id: string): Record<string, string> {
    if (!enabled.value) return {};
    if (!id && showOwner.value) throw new Error('Choose a User first.');
    return id ? { [WORKSPACE_SCOPE_HEADER]: id } : {};
  }
  function named(item: { userId: string | null; name: string }) {
    return combined.value && item.userId ? item.name + ' · ' + label(item.userId) : item.name;
  }
  return reactive({
    enabled,
    selection,
    options,
    showOwner,
    canCreate: computed(() => !showOwner.value || owners.value.length > 0),
    combined,
    owners,
    owner,
    startCreate,
    warning,
    label,
    named,
    tokens,
    reset,
    request,
    path,
    writeHeaders,
    onChange,
  });
}

export function useHistoricalRecord() {
  const route = useRoute();
  const maintainer = useIsMaintainer();
  const category = computed(() => {
    const user = route.query.user;
    if (!maintainer.value || workspaceUserIdOf(route)) return '';
    return user === 'deleted' || user === 'unknown' ? user : '';
  });
  return {
    headers: computed((): Record<string, string> =>
      category.value ? { [HEADER]: category.value } : {},
    ),
    link: (target: string) => {
      const path = pathInWorkspace(workspaceUserIdOf(route), target);
      if (!category.value) return path;
      return path + (target.includes('?') ? '&' : '?') + 'user=' + category.value;
    },
  };
}
