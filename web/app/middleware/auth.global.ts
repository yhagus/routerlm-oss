import { SETUP_PATH } from '~/lib/setup';
import type { User, UserProfile, SetupStatus } from '~/lib/users';

const LOGIN_PATH = '/login';

export default defineNuxtRouteMiddleware(async (to) => {
  const { isDocsSite, docsUrl } = useRuntimeConfig().public;
  if (isDocsSite) {
    return undefined;
  }
  if (isDocsContentPath(to.path)) {
    return docsUrl
      ? navigateTo(docsSiteUrlOf(docsUrl, to.path, to.hash), { external: true })
      : undefined;
  }

  if (['/reset-password', '/accept-invitation'].includes(to.path)) return undefined;
  const { $dashboardApi } = useNuxtApp();
  const profile = useUserProfile();
  const currentUser = useCurrentUser();
  if (currentUser.value === undefined) {
    currentUser.value = await fetchCurrentUser();
  }

  if (currentUser.value) {
    if (!profile.value) profile.value = await $dashboardApi<UserProfile>('/profile');
    if (profile.value.mustChangePassword || !profile.value.brandSlug) {
      return to.path === '/complete-profile' ? undefined : navigateTo('/complete-profile');
    }
    if (['/complete-profile', '/forgot-password'].includes(to.path)) return navigateTo('/');
    return to.path === LOGIN_PATH ? navigateTo('/') : undefined;
  }

  profile.value = null;
  const { isSetupRequired, emailEnabled } = await $dashboardApi<SetupStatus>('/auth/setup');
  useState<boolean>('email-enabled').value = emailEnabled;
  if (isSetupRequired) {
    return to.path === SETUP_PATH ? undefined : navigateTo(SETUP_PATH);
  }
  if (to.path === SETUP_PATH) {
    return navigateTo(LOGIN_PATH);
  }
  if (to.path === '/forgot-password') return emailEnabled ? undefined : navigateTo(LOGIN_PATH);
  if (to.path === LOGIN_PATH) {
    return undefined;
  }
  return navigateTo({ path: LOGIN_PATH, query: { redirect: to.fullPath } });
});

async function fetchCurrentUser(): Promise<User | null> {
  const { $dashboardApi } = useNuxtApp();
  try {
    return await $dashboardApi<User>('/auth/me');
  } catch {
    return null;
  }
}

function docsSiteUrlOf(docsUrl: string, path: string, hash: string): string {
  return `${docsUrl.replace(/\/+$/, '')}${docsSitePathOf(path)}${hash}`;
}
