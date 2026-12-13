import { toValue, type MaybeRefOrGetter } from 'vue';
import { workspaceDataKey, workspaceUserIdOf } from '~/lib/workspaceScope';

interface WorkspaceScopeOptions {
  workspaceUserId?: MaybeRefOrGetter<string | null>;
}

const dashboardWorkspace = defineUseFetchAddon({
  setup: (options: UseFetchAddonOptions<WorkspaceScopeOptions>) => {
    const { $dashboardFetch, $dashboardFetchHooks } = useNuxtApp();
    const route = useRoute();
    options.$fetch = $dashboardFetch;
    options.onRequest.unshift($dashboardFetchHooks.onRequest);
    options.onResponseError.unshift($dashboardFetchHooks.onResponseError);
    if (options.workspaceUserId === undefined) {
      options.workspaceUserId = () => workspaceUserIdOf(route) ?? null;
    }

    const callerKey = options.key;
    if (callerKey !== undefined) {
      options.key = () =>
        workspaceDataKey(toValue(callerKey), toValue(options.workspaceUserId) ?? undefined);
    }
  },
  key: (options) => toValue(options.workspaceUserId),
});

export const useDashboardApi = createUseFetch({ lazy: true, addons: [dashboardWorkspace] });
