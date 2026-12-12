<script setup lang="ts">
import { KeyRound, Trash2, UserCog, UserRound } from '@lucide/vue';
import { computed, ref } from 'vue';
import type { RowAction } from '~/components/RowActionsMenu.vue';
import { apiErrorMessage } from '~/lib/api';
import { actionsColumn, type DataTableColumn } from '~/lib/dataTable';
import { dateFormat } from '~/lib/dateFormats';
import {
  DEFAULT_NEW_USER_ROLE,
  isMaintainer,
  MIN_PASSWORD_LENGTH,
  userRoleLabels,
  userRoleOptions,
  type User,
  type UserRole,
} from '~/lib/users';

definePageMeta({ middleware: 'maintainer-only' });
useHead({ title: 'Users' });

type UserAction =
  | { kind: 'change-role'; user: User }
  | { kind: 'reset-password'; user: User }
  | { kind: 'delete'; user: User };

const USER_ACTIONS: RowAction<UserAction['kind']>[] = [
  { id: 'change-role', label: 'Change role', icon: UserCog },
  { id: 'reset-password', label: 'Reset password', icon: KeyRound },
  { id: 'delete', label: 'Delete', icon: Trash2, isDestructive: true },
];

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
const resetPasswordValue = ref('');
const changedRole = ref<UserRole>(DEFAULT_NEW_USER_ROLE);
const isActing = ref(false);
const actionError = ref('');
const isActionOpen = computed({
  get: () => action.value !== null,
  set: (isOpen) => {
    if (!isOpen) action.value = null;
  },
});

function startAction(next: UserAction): void {
  action.value = next;
  resetPasswordValue.value = '';
  changedRole.value = next.user.role;
  actionError.value = '';
}

async function runAction(): Promise<void> {
  const current = action.value;
  if (!current) return;
  isActing.value = true;
  actionError.value = '';
  try {
    if (current.kind === 'change-role') {
      await changeRole(current.user);
    } else if (current.kind === 'reset-password') {
      await $dashboardApi(`/users/${current.user.id}/password`, {
        method: 'PUT',
        body: { password: resetPasswordValue.value },
      });
      showToast(`Password reset for ${current.user.email}`);
    } else {
      await $dashboardApi(`/users/${current.user.id}`, { method: 'DELETE' });
      showToast(`Deleted ${current.user.email}`);
    }
    action.value = null;
    await afterAction(current);
  } catch (error) {
    actionError.value = apiErrorMessage(error, "That didn't work. Try again.");
  } finally {
    isActing.value = false;
  }
}

async function changeRole(user: User): Promise<void> {
  const updated = await $dashboardApi<User>(`/users/${user.id}`, {
    method: 'PATCH',
    body: { role: changedRole.value },
  });
  if (updated.id === currentUser.value?.id) {
    currentUser.value = updated;
  }
  showToast(`${updated.email} is now a ${userRoleLabels[updated.role]}`);
}

async function afterAction(done: UserAction): Promise<void> {
  if (done.kind === 'delete' && done.user.id === currentUser.value?.id) {
    currentUser.value = null;
    await navigateTo('/login');
    return;
  }
  if (!isMaintainer(currentUser.value)) {
    await navigateTo('/');
    return;
  }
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
        <div class="table-entity">
          <span class="key-icon"><UserRound :size="15" /></span><strong>{{ user.email }}</strong
          ><span v-if="user.id === currentUser?.id" class="status-badge status-badge--small"
            >You</span
          >
        </div>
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
            @select="(kind) => startAction({ kind, user })"
          />
        </div>
      </template>
    </DataTable>

    <AppDialog
      v-if="action?.kind === 'change-role'"
      v-model:open="isActionOpen"
      title="Change role"
      :description="`Choose what ${action.user.email} can manage. Maintainers manage the whole gateway; Tenants work in their own workspace.`"
    >
      <form class="form" @submit.prevent="runAction">
        <div class="field">
          <span class="field__label">Role</span>
          <AppSelect v-model="changedRole" :options="userRoleOptions" label="Role" />
        </div>
        <p v-if="actionError" class="form__error" role="alert">{{ actionError }}</p>
        <div class="dialog__actions">
          <button class="button" type="button" @click="action = null">Cancel</button>
          <button
            class="button button--primary"
            type="submit"
            :disabled="isActing || changedRole === action.user.role"
          >
            Change role
          </button>
        </div>
      </form>
    </AppDialog>

    <AppDialog
      v-if="action?.kind === 'reset-password'"
      hide-description
      v-model:open="isActionOpen"
      title="Reset password"
      :description="`Set a new password for ${action.user.email}. They are signed out everywhere and sign in again with it.`"
    >
      <form class="form" @submit.prevent="runAction">
        <label class="field"
          ><span class="field__label">New password</span
          ><input
            v-model="resetPasswordValue"
            class="text-input"
            type="password"
            autocomplete="new-password"
            :minlength="MIN_PASSWORD_LENGTH"
            required
        /></label>
        <p v-if="actionError" class="form__error" role="alert">{{ actionError }}</p>
        <div class="dialog__actions">
          <button class="button" type="button" @click="action = null">Cancel</button>
          <button class="button button--primary" type="submit" :disabled="isActing">
            Reset password
          </button>
        </div>
      </form>
    </AppDialog>

    <AppDialog
      v-if="action?.kind === 'delete'"
      v-model:open="isActionOpen"
      title="Delete User"
      :description="`${action.user.email} loses access to the dashboard at once. This can't be undone.`"
    >
      <p v-if="actionError" class="form__error" role="alert">{{ actionError }}</p>
      <div class="dialog__actions">
        <button class="button" type="button" @click="action = null">Cancel</button>
        <button class="button button--danger" type="button" :disabled="isActing" @click="runAction">
          Delete User
        </button>
      </div>
    </AppDialog>
  </div>
</template>
