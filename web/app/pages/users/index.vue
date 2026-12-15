<script setup lang="ts">
import { companyBody } from '~/lib/companyBody';
import { Plus, MailPlus } from '@lucide/vue';
import { computed, ref } from 'vue';
import { choiceFilterTokens } from '~/lib/activeFilters';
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
  type DirectoryUser,
  type Invitation,
  type SetupStatus,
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
  refresh: refreshUsers,
} = useDashboardApi<DirectoryUser[]>('/users');

const {
  data: invitations,
  error: inviteError,
  refresh: refreshInvitations,
  status: inviteStatus,
} = useDashboardApi<Invitation[]>('/invitations');
const { data: setup, refresh: refreshSetup } = useDashboardApi<SetupStatus>('/auth/setup');
const isLoadingUsers = computed(
  () =>
    (usersStatus.value === 'pending' && !users.value) ||
    (inviteStatus.value === 'pending' && !invitations.value),
);
const emailById = computed(() => new Map((users.value ?? []).map((user) => [user.id, user.email])));
const isInviting = ref(false);
const brandName = ref('');
const brandLogo = ref<string | null>(null);
const pendingEmail = ref('');
const page = useQueryPage();
const filter = useQueryParam('status', {
  default: '',
  isValid: oneOf(['', 'active', 'pending', 'expired']),
});
const options = [
  { label: 'All statuses', value: '' },
  { label: 'Active', value: 'active' },
  { label: 'Pending invitation', value: 'pending' },
  { label: 'Expired', value: 'expired' },
];
const activeFilters = computed(() => choiceFilterTokens('Status', filter, options));
watch(filter, () => {
  page.value = 1;
});
type Entry = DirectoryUser | Invitation;
const rows = computed<Entry[]>(() => {
  const entries: Entry[] = [...(invitations.value ?? []), ...(users.value ?? [])];
  return entries.filter(
    (entry) =>
      filter.value === '' || filter.value === ('status' in entry ? entry.status : 'active'),
  );
});
function addedByLabel(user: Entry): string {
  const addedBy = 'invitedBy' in user ? user.invitedBy : user.createdById;
  return (addedBy && emailById.value.get(addedBy)) || '—';
}
async function refresh() {
  await Promise.all([refreshUsers(), refreshInvitations(), refreshSetup()]);
}
const hasPendingDelivery = computed(
  () => invitations.value?.some((entry) => entry.deliveryStatus === 'queued') ?? false,
);
usePollWhileVisible(() => refreshInvitations({ dedupe: 'defer' }), 5000, hasPendingDelivery);
const columns: DataTableColumn<Entry>[] = [
  {
    id: 'company',
    header: 'Company',
    accessorFn: (user) =>
      'brandName' in user ? user.brandName + ' ' + (user.brandSlug ?? '') : '',
  },
  { id: 'user', header: 'Email', enableHiding: false, accessorFn: (user) => user.email },
  { id: 'role', header: 'Role' },
  { id: 'status', header: 'Status' },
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

const cancelInvitation = computed(
  () => !!pendingEmail.value && pendingEmail.value === newEmail.value,
);
async function closeCreate(): Promise<void> {
  isAdding.value = false;
  newEmail.value = '';
  brandName.value = '';
  brandLogo.value = null;
  pendingEmail.value = '';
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
      body: companyBody({
        email: newEmail.value,
        password: newPassword.value,
        role: newRole.value,
        brandName: brandName.value,
        brandLogo: brandLogo.value,
        cancelInvitation: cancelInvitation.value,
      }),
    });
    await closeCreate();
    showToast(`Created ${created.email}`);
    await refresh();
  } catch (error) {
    createError.value = apiErrorMessage(error, "Couldn't create the User.");
    pendingEmail.value =
      createError.value === 'A pending invitation exists for this email' ? newEmail.value : '';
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
      description="Select an email to open a workspace, or invite someone to set up their own."
    >
      <button
        type="button"
        class="button"
        :disabled="!setup?.emailEnabled"
        @click="isInviting = true"
      >
        <MailPlus :size="14" /> Invite User
      </button>
      <button ref="addButton" type="button" class="button button--primary" @click="isAdding = true">
        <Plus :size="14" /> Add User
      </button>
    </PageHeading>

    <InviteUserDialog
      v-if="isInviting"
      @close="isInviting = false"
      @done="
        isInviting = false;
        refresh();
      "
    />
    <AppDialog
      v-if="isAdding"
      :open="isAdding"
      title="Add User"
      description="Share the temporary password directly. The user must change it at first sign-in."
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
        <CompanyFields v-model:brand-name="brandName" v-model:brand-logo="brandLogo" />
        <p v-if="cancelInvitation" role="alert" class="dialog__description">
          This email has a pending invitation. Revoke it and create the user now?
        </p>
        <p v-else-if="createError" class="form__error" role="alert">{{ createError }}</p>
        <div class="dialog__actions">
          <button type="button" class="button" :disabled="isCreating" @click="closeCreate">
            Cancel
          </button>
          <button class="button button--primary" type="submit" :disabled="isCreating">
            <template v-if="cancelInvitation">Revoke invitation and add</template
            ><template v-else>{{ isCreating ? 'Adding…' : 'Add User' }}</template>
          </button>
        </div>
      </form>
    </AppDialog>

    <DataTable
      class="users-table"
      :column-class="(id) => `users-table__${id}`"
      table-id="users"
      label="Users"
      search-placeholder="Search email or company"
      :columns="columns"
      :rows="rows"
      :filters="activeFilters"
      @clear-filters="filter = ''"
      :default-hidden-columns="['addedBy']"
      :get-row-id="(user) => user.id"
      :is-loading="isLoadingUsers"
      :error="loadError || inviteError"
      :refresh="refresh"
    >
      <template #controls
        ><AppSelect label="Status" v-model="filter" :options="options"
      /></template>
      <template #cell-company="{ row }">
        <div v-if="'brandName' in row" class="company-cell">
          <BrandAvatar :brand="row" />
          <div>
            <NuxtLink class="user-link" :to="workspaceRootPath(row.id)">
              <strong>{{ row.brandName }}</strong>
            </NuxtLink>
            <div v-if="row.brandSlug" class="company-slug">
              {{ row.brandSlug }}<CopyIconButton :text="row.brandSlug" label="brand slug" />
            </div>
          </div>
        </div>
        <span v-else>—</span>
      </template>
      <template #cell-status="{ row }">
        <template v-if="'status' in row">
          <span class="status-badge status-badge--warn">{{
            row.status === 'pending' ? 'Pending invitation' : 'Expired'
          }}</span>
          <p v-if="row.deliveryStatus === 'failed'" class="form__error">Delivery failed</p>
          <p v-else-if="row.deliveryStatus === 'queued'" class="dialog__description">
            Email queued
          </p>
          <p v-if="row.expiresAt && row.status === 'pending'" class="dialog__description">
            Expires {{ dateFormat.format(new Date(row.expiresAt)) }}
          </p>
        </template>
        <span v-else class="status-badge status-badge--good">Active</span>
      </template>
      <template #cell-user="{ row: user }">
        <span v-if="'status' in user">{{ user.email }}</span>
        <NuxtLink v-else class="table-entity user-link" :to="workspaceRootPath(user.id)">
          <strong>{{ user.email }}</strong
          ><span v-if="user.id === currentUser?.id" class="status-badge users-table__self"
            >You</span
          >
        </NuxtLink>
      </template>
      <template #cell-added="{ row: user }">
        <span class="users-table__meta">Added </span
        ><span class="tabular">{{ dateFormat.format(new Date(user.createdAt)) }}</span>
      </template>
      <template #cell-role="{ row: user }">{{
        'role' in user ? userRoleLabels[user.role] : 'Tenant'
      }}</template>
      <template #cell-addedBy="{ row: user }"
        ><span class="users-table__meta">Added by </span>{{ addedByLabel(user) }}</template
      >
      <template #cell-actions="{ row: user }">
        <InvitationActions
          v-if="'status' in user"
          :invitation="user"
          :email-enabled="!!setup?.emailEnabled"
          @done="refresh"
        />
        <UserActions
          v-else
          :user="user"
          :email-enabled="!!setup?.emailEnabled"
          @done="handleActionDone"
        />
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
:deep(.page-heading__controls .button) {
  white-space: nowrap;
}
@media (max-width: 560px) {
  :deep(.page-heading__controls) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
:deep(.users-table__user) {
  white-space: normal;
  overflow-wrap: anywhere;
}

.user-link {
  cursor: pointer;
}
.user-link:hover strong {
  text-decoration: underline;
}

.company-cell,
.company-slug {
  display: flex;
  gap: 8px;
  align-items: center;
  white-space: normal;
  overflow-wrap: anywhere;
}
.company-slug {
  gap: 4px;
  color: var(--muted);
  font-size: 11px;
}
</style>
