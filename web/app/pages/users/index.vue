<script setup lang="ts">
import { UserRound } from '@lucide/vue';
import { computed, ref } from 'vue';
import { apiErrorMessage } from '~/lib/api';
import { actionsColumn, type DataTableColumn } from '~/lib/dataTable';
import { dateFormat } from '~/lib/dateFormats';
import { USER_ACTIONS, userActionKey, type UserAction } from '~/lib/userActions';
import {
  DEFAULT_NEW_USER_ROLE,
  MIN_PASSWORD_LENGTH,
  userRoleLabels,
  userRoleOptions,
  type User,
  type UserRole,
} from '~/lib/users';
import { workspaceRootPath } from '~/lib/workspaceScope';

definePageMeta({ middleware: 'maintainer-only' });
useHead({ title: 'Users' });

const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const currentUser = useCurrentUser();
const {
  data: users,
  error: loadError,
  status: usersStatus,
  refresh,
} = useDashboardApi<User[]>('/users');

const isLoadingUsers = computed(() => usersStatus.value === 'pending' && !users.value);

const emailById = computed(() => new Map((users.value ?? []).map((user) => [user.id, user.email])));

function addedByLabel(user: User): string {
  return (user.createdById && emailById.value.get(user.createdById)) || '—';
}

const columns: DataTableColumn<User>[] = [
  { id: 'user', header: 'User', enableHiding: false, accessorFn: (user) => user.email },
  { id: 'role', header: 'Role', accessorFn: (user) => userRoleLabels[user.role] },
  { id: 'added', header: 'Added' },
  { id: 'addedBy', header: 'Added by', accessorFn: addedByLabel },
  actionsColumn(),
];

const newEmail = ref('');
const newPassword = ref('');
const newRole = ref<UserRole>(DEFAULT_NEW_USER_ROLE);
const isCreating = ref(false);
const createError = ref('');

async function createUser(): Promise<void> {
  isCreating.value = true;
  createError.value = '';
  try {
    const created = await $dashboardApi<User>('/users', {
      method: 'POST',
      body: { email: newEmail.value, password: newPassword.value, role: newRole.value },
    });
    newEmail.value = '';
    newPassword.value = '';
    newRole.value = DEFAULT_NEW_USER_ROLE;
    showToast(`Created ${created.email}`);
    await refresh();
  } catch (error) {
    createError.value = apiErrorMessage(error, "Couldn't create the User.");
  } finally {
    isCreating.value = false;
  }
}

const action = ref<UserAction | null>(null);

async function handleActionDone(): Promise<void> {
  action.value = null;
  await refresh();
}
</script>

<template>
  <div class="page-view">
    <PageHeading
      title="Users"
      description="People who can sign in to the dashboard. Maintainers manage the whole gateway; Tenants work in their own workspace."
    />

    <section class="panel">
      <div class="panel-heading">
        <div>
          <h2>Add a User</h2>
          <p>Share the email and password with them yourself; RouterLM sends no email.</p>
        </div>
      </div>
      <form class="form form--inline" @submit.prevent="createUser">
        <label class="field"
          ><span class="field__label">Email</span
          ><input v-model="newEmail" class="text-input" type="email" autocomplete="off" required
        /></label>
        <label class="field"
          ><span class="field__label">Password</span
          ><input
            v-model="newPassword"
            class="text-input"
            type="password"
            autocomplete="new-password"
            :minlength="MIN_PASSWORD_LENGTH"
            required
        /></label>
        <div class="field">
          <span class="field__label">Role</span>
          <AppSelect v-model="newRole" :options="userRoleOptions" label="Role" />
        </div>
        <button class="button button--primary" type="submit" :disabled="isCreating">
          Add User
        </button>
        <p v-if="createError" class="form__error" role="alert">{{ createError }}</p>
      </form>
    </section>

    <DataTable
      table-id="users"
      label="Users"
      search-placeholder="Search email"
      :columns="columns"
      :rows="users ?? []"
      :get-row-id="(user) => user.id"
      :is-loading="isLoadingUsers"
      :error="loadError"
      :refresh="refresh"
    >
      <template #cell-user="{ row: user }">
        <NuxtLink class="table-entity" :to="workspaceRootPath(user.id)">
          <span class="key-icon"><UserRound :size="15" /></span><strong>{{ user.email }}</strong
          ><span v-if="user.id === currentUser?.id" class="status-badge status-badge--small"
            >You</span
          >
        </NuxtLink>
      </template>
      <template #cell-added="{ row: user }">
        <span class="tabular">{{ dateFormat.format(new Date(user.createdAt)) }}</span>
      </template>
      <template #cell-role="{ row: user }">{{ userRoleLabels[user.role] }}</template>
      <template #cell-addedBy="{ row: user }">{{ addedByLabel(user) }}</template>
      <template #cell-actions="{ row: user }">
        <div class="row-actions">
          <RowActionsMenu
            :label="`Actions for ${user.email}`"
            :actions="USER_ACTIONS"
            @select="(kind) => (action = { kind, user })"
          />
        </div>
      </template>
    </DataTable>

    <UserActionDialog
      v-if="action"
      :key="userActionKey(action)"
      :action="action"
      @close="action = null"
      @done="handleActionDone"
    />
  </div>
</template>
