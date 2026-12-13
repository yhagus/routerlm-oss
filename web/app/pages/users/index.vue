<script setup lang="ts">
import { Plus, UserRound } from '@lucide/vue';
import { computed, ref } from 'vue';
import { apiErrorMessage } from '~/lib/api';
import { actionsColumn, type DataTableColumn } from '~/lib/dataTable';
import { dateFormat } from '~/lib/dateFormats';
import type { UserAction } from '~/lib/userActions';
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
  { id: 'role', header: 'Role' },
  { id: 'added', header: 'Added' },
  { id: 'addedBy', header: 'Added by' },
  actionsColumn(),
];

const addButton = useTemplateRef<HTMLButtonElement>('addButton');
const directory = useTemplateRef<HTMLElement>('directory');
const isAdding = ref(false);
const newEmail = ref('');
const newPassword = ref('');
const newRole = ref<UserRole>(DEFAULT_NEW_USER_ROLE);
const isCreating = ref(false);
const createError = ref('');

async function closeCreate(): Promise<void> {
  isAdding.value = false;
  newEmail.value = '';
  newPassword.value = '';
  newRole.value = DEFAULT_NEW_USER_ROLE;
  createError.value = '';
  await nextTick();
  addButton.value?.focus();
}

async function createUser(): Promise<void> {
  isCreating.value = true;
  createError.value = '';
  try {
    const created = await $dashboardApi<User>('/users', {
      method: 'POST',
      body: { email: newEmail.value, password: newPassword.value, role: newRole.value },
    });
    await closeCreate();
    showToast(`Created ${created.email}`);
    await refresh();
  } catch (error) {
    createError.value = apiErrorMessage(error, "Couldn't create the User.");
  } finally {
    isCreating.value = false;
  }
}

async function handleActionDone(action: UserAction): Promise<void> {
  if (action.kind === 'delete') {
    directory.value?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  }
  await refresh();
}
</script>

<template>
  <div ref="directory" class="page-view">
    <PageHeading
      title="Users"
      description="Select an email to manage that user's workspace. Maintainers manage the whole gateway. Tenants manage only their own workspace."
    >
      <button ref="addButton" type="button" class="button button--primary" @click="isAdding = true">
        <Plus :size="14" /> Add User
      </button>
    </PageHeading>

    <AppDialog
      v-if="isAdding"
      :open="isAdding"
      title="Add User"
      description="Share the email and password with the user yourself. RouterLM doesn't send an email."
      @update:open="!$event && !isCreating && closeCreate()"
    >
      <form class="form form--full-width-selects" @submit.prevent="createUser">
        <label class="field"
          ><span class="field__label">Email</span
          ><input v-model="newEmail" class="text-input" type="email" autocomplete="off" required
        /></label>
        <label class="field"
          ><span class="field__label">Password</span
          ><input
            v-model="newPassword"
            aria-describedby="create-password-hint"
            class="text-input"
            type="password"
            autocomplete="new-password"
            :minlength="MIN_PASSWORD_LENGTH"
            required
        /></label>
        <small id="create-password-hint" class="user-hint"
          >At least {{ MIN_PASSWORD_LENGTH }} characters.</small
        >
        <div class="field">
          <span class="field__label">Role</span>
          <AppSelect v-model="newRole" :options="userRoleOptions" label="Role" />
        </div>
        <p v-if="createError" class="form__error" role="alert">{{ createError }}</p>
        <div class="dialog__actions">
          <button type="button" class="button" :disabled="isCreating" @click="closeCreate">
            Cancel
          </button>
          <button class="button button--primary" type="submit" :disabled="isCreating">
            {{ isCreating ? 'Adding…' : 'Add User' }}
          </button>
        </div>
      </form>
    </AppDialog>

    <DataTable
      class="users-table"
      :column-class="(id) => `users-table__${id}`"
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
          ><span v-if="user.id === currentUser?.id" class="status-badge users-table__self"
            >You</span
          >
        </NuxtLink>
      </template>
      <template #cell-added="{ row: user }">
        <span class="users-table__meta">Added </span
        ><span class="tabular">{{ dateFormat.format(new Date(user.createdAt)) }}</span>
      </template>
      <template #cell-role="{ row: user }">{{ userRoleLabels[user.role] }}</template>
      <template #cell-addedBy="{ row: user }"
        ><span class="users-table__meta">Added by </span>{{ addedByLabel(user) }}</template
      >
      <template #cell-actions="{ row: user }">
        <UserActions :user="user" @done="handleActionDone" />
      </template>
    </DataTable>
  </div>
</template>
