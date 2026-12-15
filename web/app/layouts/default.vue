<script setup lang="ts">
import { ArrowLeft, LogOut, Menu, Monitor, Moon, ShieldCheck, Sun, X } from '@lucide/vue';
import { useMediaQuery } from '@vueuse/core';
import { DialogContent, DialogOverlay, DialogRoot, DialogTitle, DialogTrigger } from 'reka-ui';
import { computed, provide, ref, useTemplateRef, watch } from 'vue';
import { navigationGroupsFor } from '~/lib/navigation';
import { CATALOG_GAPS_PATH, catalogGapsOf, type CatalogGapPage } from '~/lib/catalogGaps';
import {
  navigationItemOf,
  pathInWorkspace,
  WORKSPACE_SWITCHER_TARGET,
  workspaceUserIdOf,
} from '~/lib/workspaceScope';
import { formatCount } from '~/lib/usage';
import type { WaitingRequestCount } from '~/lib/waitingRequests';

const route = useRoute();
const theme = useTheme();
const currentUser = useCurrentUser();
const profile = useUserProfile();
const isMaintainer = useIsMaintainer();
const workspaceId = computed(() => workspaceUserIdOf(route));
const visibleNavigationGroups = computed(() =>
  navigationGroupsFor(isMaintainer.value && !workspaceId.value),
);
const { message: toastMessage } = useToast();
const { $dashboardApi } = useNuxtApp();

const isMobile = useMediaQuery('(max-width: 760px)');
const isMobileNavOpen = ref(false);
const navigation = useTemplateRef<HTMLElement>('navigation');
provide(WORKSPACE_SWITCHER_TARGET, useTemplateRef<HTMLElement>('switcher'));

function revealCurrentLink(): void {
  navigation.value?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
}

watch(navigation, revealCurrentLink, { flush: 'post' });

watch([() => route.path, isMobile], () => (isMobileNavOpen.value = false));

const activeItem = computed(() => navigationItemOf(route));
const pageError = useError();
const { t: updatesLabels } = useUpdatesLanguage();
const pageTitle = computed(() => {
  if (route.path === '/updates') return updatesLabels.value.name;
  if (route.path === '/profile') return 'Profile';
  if (activeItem.value) return activeItem.value.label;
  if (!pageError.value) return '';
  return pageError.value.statusCode === 404 ? 'Not found' : 'Error';
});
const themeIcon = computed(() => {
  if (theme.preference.value === 'dark') return Moon;
  if (theme.preference.value === 'light') return Sun;
  return Monitor;
});
const showBadges = computed(() => !workspaceId.value);
const WAITING_COUNT_INTERVAL_MS = 10_000;
const { data: waitingCount, refresh: refreshWaitingCount } = useDashboardApi<WaitingRequestCount>(
  '/waiting-requests/count',
  { workspaceUserId: null, immediate: showBadges.value },
);
usePollWhileVisible(
  () => refreshWaitingCount({ dedupe: 'defer' }),
  WAITING_COUNT_INTERVAL_MS,
  showBadges,
);

const NEWEST_MODELS_FOR_BADGE = 5;
const { data: newestModels, refresh: refreshNewestModels } = useDashboardApi<CatalogGapPage>(
  CATALOG_GAPS_PATH,
  {
    key: 'model-releases-badge',
    query: { page: 1, pageSize: NEWEST_MODELS_FOR_BADGE },
    immediate: isMaintainer.value && showBadges.value,
    workspaceUserId: null,
  },
);

watch(showBadges, (visible) => {
  if (visible && isMaintainer.value) void refreshNewestModels();
});

function navigationBadgeOf(path: string): string | undefined {
  if (workspaceId.value) return undefined;
  if (path === '/waiting-requests') {
    const count = waitingCount.value?.count ?? 0;
    return count > 0 ? formatCount(count) : undefined;
  }
  if (path === '/model-releases') {
    const count = catalogGapsOf(newestModels.value?.items ?? []).length;
    return count > 0 ? formatCount(count) : undefined;
  }
  return undefined;
}

const userInitial = computed(() => currentUser.value?.email.charAt(0).toUpperCase() ?? '');

async function signOut(): Promise<void> {
  await $dashboardApi('/auth/logout', { method: 'POST' });
  currentUser.value = null;
  profile.value = null;
  await navigateTo('/login');
}
</script>

<template>
  <div class="app-shell">
    <RouteField />
    <DialogRoot v-model:open="isMobileNavOpen">
      <DialogOverlay v-if="isMobile" class="nav-scrim" />
      <component
        :is="isMobile ? DialogContent : 'aside'"
        class="sidebar"
        :class="{ 'sidebar--workspace': workspaceId }"
        :aria-describedby="undefined"
      >
        <DialogTitle v-if="isMobile" class="sr-only">Navigation</DialogTitle>
        <div class="sidebar__brand">
          <div class="brand">
            <span class="brand__mark">R</span><span>router<span>lm</span></span>
          </div>
          <button
            v-if="isMobile"
            class="icon-button sidebar__close"
            aria-label="Close navigation"
            @click="isMobileNavOpen = false"
          >
            <X :size="18" />
          </button>
        </div>
        <div v-if="workspaceId" class="sidebar__workspace">
          <NuxtLink class="sidebar__return" to="/users"
            ><ArrowLeft :size="14" /> All users</NuxtLink
          >
          <div ref="switcher" class="sidebar__switcher"></div>
        </div>
        <nav
          ref="navigation"
          class="sidebar__nav"
          :aria-label="workspaceId ? 'User workspace' : 'Primary navigation'"
        >
          <template v-for="group in visibleNavigationGroups" :key="group.label">
            <span class="nav-group-label">{{ group.label }}</span>
            <NuxtLink
              v-for="item in group.items"
              :key="item.path"
              :to="pathInWorkspace(workspaceId, item.path)"
              class="nav-item"
              @click="isMobileNavOpen = false"
              :class="{ 'nav-item--active': activeItem?.path === item.path }"
              :aria-current="activeItem?.path === item.path ? 'page' : undefined"
              active-class=""
              exact-active-class=""
            >
              <component :is="item.icon" :size="17" :stroke-width="1.8" /><span>{{
                item.label
              }}</span
              ><span v-if="navigationBadgeOf(item.path)" class="nav-item__badge tabular">{{
                navigationBadgeOf(item.path)
              }}</span>
            </NuxtLink>
          </template>
        </nav>
        <div class="sidebar__footer">
          <div class="profile">
            <BrandAvatar v-if="profile" :brand="profile" /><span
              v-else
              class="profile__avatar"
              aria-hidden="true"
              >{{ userInitial }}</span
            ><span
              ><NuxtLink
                to="/profile"
                aria-label="Open profile"
                title="Profile"
                class="account-link"
                ><strong>{{ profile?.brandName ?? 'Profile' }}</strong
                ><small>{{ currentUser?.email }}</small></NuxtLink
              ></span
            ><button class="icon-button" aria-label="Sign out" title="Sign out" @click="signOut">
              <LogOut :size="15" />
            </button>
          </div>
        </div>
      </component>
      <main class="main-content">
        <header class="topbar">
          <DialogTrigger
            v-if="isMobile"
            class="icon-button mobile-menu"
            aria-label="Open navigation"
          >
            <Menu :size="20" />
          </DialogTrigger>
          <div class="breadcrumbs" :class="{ 'breadcrumbs--workspace': workspaceId }">
            <span v-show="workspaceId" id="workspace-identity"></span>
            <span v-if="!workspaceId">RouterLM</span><span v-if="!workspaceId">/</span
            ><strong>{{ pageTitle }}</strong>
          </div>
          <div class="topbar__actions">
            <div v-show="workspaceId" id="workspace-actions"></div>
            <WhatsNew v-if="profile" />
            <TimeZoneMenu />
            <AppSelect
              class="topbar__theme-select"
              menu-class="topbar__theme-menu"
              menu-align="end"
              :model-value="theme.preference.value"
              label="Color theme"
              :options="[
                { label: 'System', value: 'system' },
                { label: 'Light', value: 'light' },
                { label: 'Dark', value: 'dark' },
              ]"
              @update:model-value="theme.setPreference"
            >
              <template #leading
                ><component :is="themeIcon" :size="15" :stroke-width="1.8"
              /></template>
            </AppSelect>
          </div>
        </header>
        <div class="page-wrap">
          <slot />
        </div>
      </main>
    </DialogRoot>
    <Transition name="toast"
      ><div v-if="toastMessage" class="toast" role="status" aria-live="polite">
        <ShieldCheck :size="16" />{{ toastMessage }}
      </div></Transition
    >
  </div>
</template>

<style scoped>
.account-link {
  color: var(--ink);
  text-decoration: none;
  display: grid;
  gap: 2px;
  min-width: 0;
}
.account-link:hover strong {
  text-decoration: underline;
}
.account-link small {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
