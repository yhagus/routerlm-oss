<script setup lang="ts">
import { ChevronsUpDown, CloudOff } from '@lucide/vue';
import { computed, inject } from 'vue';
import type { UserAction } from '~/lib/userActions';
import { userRoleLabels, type User } from '~/lib/users';
import {
  navigationItemOf,
  pathInWorkspace,
  WORKSPACE_SWITCHER_TARGET,
  workspaceUserIdOf,
} from '~/lib/workspaceScope';

definePageMeta({ middleware: 'maintainer-only' });

const route = useRoute();
const switcher = inject(WORKSPACE_SWITCHER_TARGET);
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

const emailParts = computed(() => {
  const email = workspaceUser.value?.email ?? '';
  const suffixStart = Math.max(email.lastIndexOf('@'), email.length - 11);
  return { prefix: email.slice(0, suffixStart), suffix: email.slice(suffixStart) };
});

const userOptions = computed(() => {
  const selected = workspaceUser.value;
  if (!selected) return [];
  const others = (users.value ?? []).filter((user) => user.id !== selected.id);
  return [selected, ...others].map((user) => ({ label: user.email, value: user.id }));
});

async function handleSwitchUser(nextUserId: string): Promise<void> {
  await navigateTo(pathInWorkspace(nextUserId, navigationItemOf(route)?.path ?? '/'));
}

async function handleActionDone(done: UserAction): Promise<void> {
  if (done.kind === 'delete') {
    await navigateTo('/users');
    return;
  }
  await refreshUsers();
}
</script>

<template>
  <div class="page-view workspace-view">
    <Teleport v-if="switcher" :to="switcher">
      <AppSelect
        v-if="workspaceUser"
        :model-value="workspaceUserId"
        :options="userOptions"
        :label="`Switch workspace, currently ${workspaceUser.email}`"
        searchable
        trigger-class="workspace-picker"
        menu-class="workspace-switcher"
        @update:model-value="handleSwitchUser"
      >
        <template #trigger>
          <span class="workspace-picker__avatar" aria-hidden="true">{{
            workspaceUser.email.charAt(0).toUpperCase()
          }}</span>
          <span class="workspace-picker__text" :title="workspaceUser.email">
            <strong
              ><span>{{ emailParts.prefix }}</span><span>{{ emailParts.suffix }}</span></strong
            >
            <small>{{
              workspaceUser.id === currentUser?.id
                ? 'Your workspace'
                : userRoleLabels[workspaceUser.role] + ' workspace'
            }}</small>
          </span>
          <ChevronsUpDown :size="15" aria-hidden="true" />
        </template>
      </AppSelect>
      <span v-else class="workspace-picker__status" role="status">{{
        loadError ? 'Workspace unavailable' : 'Loading workspace…'
      }}</span>
    </Teleport>
    <Teleport to="#workspace-identity">
      <span :title="workspaceUser?.email">{{ workspaceUser?.email ?? 'Workspace' }}</span>
    </Teleport>
    <Teleport to="#workspace-actions">
      <UserActions
        v-if="workspaceUser"
        :key="workspaceUser.id"
        workspace
        :user="workspaceUser"
        @done="handleActionDone"
      />
    </Teleport>

    <EmptyState
      v-if="loadError"
      class="panel empty-state--standalone"
      :icon="CloudOff"
      tone="error"
    >
      <strong>Couldn't load this User.</strong
      ><button class="button data-table__retry" type="button" @click="refreshUsers()">Retry</button>
    </EmptyState>

    <NuxtPage v-else />
  </div>
</template>
