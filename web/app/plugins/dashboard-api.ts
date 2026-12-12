import {
  ofetch,
  type FetchContext,
  type FetchOptions,
  type MappedResponseType,
  type ResponseType,
} from 'ofetch';
import type { RouteLocationNormalizedLoaded } from 'vue-router';
import { WORKSPACE_SCOPE_HEADER, workspaceUserIdOf } from '~/lib/workspaceScope';

const UNAUTHORIZED = 401;

export type DashboardApi = <T = unknown, R extends ResponseType = 'json'>(
  path: string,
  options?: DashboardApiOptions<R>,
) => Promise<MappedResponseType<R, T>>;

type DashboardApiOptions<R extends ResponseType> = Omit<FetchOptions<R>, 'method'> & {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
};

export interface DashboardFetchHooks {
  onRequest: (context: FetchContext) => void;
  onResponseError: (context: FetchContext) => Promise<void>;
}

function workspaceUserIdFor(
  options: object,
  currentRoute: RouteLocationNormalizedLoaded,
): string | undefined {
  if (!('workspaceUserId' in options)) return workspaceUserIdOf(currentRoute);
  const chosen = toValue(options.workspaceUserId);
  return typeof chosen === 'string' ? chosen : undefined;
}

export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter();
  const hooks: DashboardFetchHooks = {
    onRequest({ options }) {
      const workspaceUserId = workspaceUserIdFor(options, router.currentRoute.value);
      if (workspaceUserId) {
        options.headers.set(WORKSPACE_SCOPE_HEADER, workspaceUserId);
      }
    },
    async onResponseError({ response }) {
      if (response?.status !== UNAUTHORIZED) {
        return;
      }
      const currentUser = useCurrentUser();
      if (!currentUser.value) {
        return;
      }
      currentUser.value = null;
      await nuxtApp.runWithContext(() => navigateTo('/login'));
    },
  };
  const options: FetchOptions = { baseURL: '/api', ...hooks };
  const dashboardApi: DashboardApi = ofetch.create(options);
  const dashboardFetch = $fetch.create(options);

  return { provide: { dashboardApi, dashboardFetch, dashboardFetchHooks: hooks } };
});
