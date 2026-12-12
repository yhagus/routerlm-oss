<script setup lang="ts">
import { ArrowLeft, CloudOff, UserRound } from '@lucide/vue';
import { computed, ref } from 'vue';
import { findNavigationItem, navigationGroupsFor } from '~/lib/navigation';
import {
  USER_ACTIONS,
  userActionKey,
  type UserAction,
  type UserActionKind,
} from '~/lib/userActions';
import { userRoleLabels, type User } from '~/lib/users';
import { pathInWorkspace, workspaceRootPath, workspaceUserIdOf } from '~/lib/workspaceScope';

definePageMeta({ middleware: 'maintainer-only' });

const route = useRoute();
const currentUser = useCurrentUser();
const workspaceUserId = computed(() => workspaceUserIdOf(route) ?? '');
const {
  data: users,
  error: loadError,
  refresh: refreshUsers,
} = useDashboardApi<User[]>('/users', { workspaceUserId: null });

const workspaceUser = computed(() =>
  users.value?.find((user) => user.id === workspaceUserId.value),
);
useMissingResource(() => users.value !== undefined && !workspaceUser.value, 'User');

const workspaceNavigation = navigationGroupsFor(false).flatMap((group) => group.items);
const activeSection = computed(() => {
  const pathInsideWorkspace = route.path.slice(workspaceRootPath(workspaceUserId.value).length);
  return findNavigationItem(pathInsideWorkspace || '/');
});
const userOptions = computed(() =>
  (users.value ?? []).map((user) => ({ label: user.email, value: user.id })),
);

async function handleSwitchUser(nextUserId: string): Promise<void> {
  await navigateTo(pathInWorkspace(nextUserId, activeSection.value?.path ?? '/'));
}

const action = ref<UserAction | null>(null);

function handleSelectAction(kind: UserActionKind): void {
  if (workspaceUser.value) action.value = { kind, user: workspaceUser.value };
}

async function handleActionDone(done: UserAction): Promise<void> {
  action.value = null;
  if (done.kind === 'delete') {
    await navigateTo('/users');
    return;
  }
  await refreshUsers();
}
</script>

<template>
  <div class="page-view workspace-view">
    <NuxtLink class="back-link" to="/users"><ArrowLeft :size="13" /> Users</NuxtLink>

    <EmptyState
      v-if="loadError"
      class="panel empty-state--standalone"
      :icon="CloudOff"
      tone="error"
    >
      <strong>Couldn't load this User.</strong
      ><span>Check that the backend is running, then reload the page.</span>
    </EmptyState>

    <template v-else>
      <section class="workspace-hero" :aria-busy="!workspaceUser">
        <span class="key-icon"><UserRound :size="15" /></span>
        <div class="workspace-hero__title">
          <h2>{{ workspaceUser?.email ?? 'User' }}</h2>
          <p>
            <span v-if="workspaceUser" class="status-badge">{{
              userRoleLabels[workspaceUser.role]
            }}</span
            ><span v-if="workspaceUser?.id === currentUser?.id" class="status-badge">You</span
            ><span
              >Changes here apply to this User's workspace. You stay signed in as yourself.</span
            >
          </p>
        </div>
        <div class="workspace-hero__actions">
          <AppSelect
            :model-value="workspaceUserId"
            :options="userOptions"
            label="Switch User"
            searchable
            menu-align="end"
            @update:model-value="handleSwitchUser"
          />
          <RowActionsMenu
            v-if="workspaceUser"
            :label="`Actions for ${workspaceUser.email}`"
            :actions="USER_ACTIONS"
            @select="handleSelectAction"
          />
        </div>
      </section>

      <nav class="tabs__list workspace-nav" aria-label="Workspace">
        <NuxtLink
          v-for="item in workspaceNavigation"
          :key="item.path"
          class="tabs__trigger"
          :to="pathInWorkspace(workspaceUserId, item.path)"
          :data-state="activeSection?.path === item.path ? 'active' : undefined"
          :aria-current="activeSection?.path === item.path ? 'page' : undefined"
          active-class=""
          exact-active-class=""
        >
          {{ item.label }}
        </NuxtLink>
      </nav>

      <NuxtPage />
    </template>

    <UserActionDialog
      v-if="action"
      :key="userActionKey(action)"
      :action="action"
      @close="action = null"
      @done="handleActionDone"
    />
  </div>
</template>
