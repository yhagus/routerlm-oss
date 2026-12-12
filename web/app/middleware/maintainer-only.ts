import { isMaintainer } from '~/lib/users';

export default defineNuxtRouteMiddleware(() => {
  if (!isMaintainer(useCurrentUser().value)) {
    return navigateTo('/');
  }
  return undefined;
});
