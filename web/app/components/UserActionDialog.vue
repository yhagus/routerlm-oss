<script setup lang="ts">
import { companyBody } from '~/lib/companyBody';
import { computed, ref } from 'vue';
import { apiErrorMessage } from '~/lib/api';
import type { UserAction } from '~/lib/userActions';
import {
  isMaintainer,
  userRoleLabels,
  userRoleOptions,
  type User,
  type UserRole,
} from '~/lib/users';

const props = defineProps<{ action: UserAction }>();
const emit = defineEmits<{ close: []; done: [action: UserAction] }>();

const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const currentUser = useCurrentUser();

const brandName = ref(props.action.user.brandName);
const brandLogo = ref(props.action.user.brandLogo);
const profile = useUserProfile();
const changedRole = ref<UserRole>(props.action.user.role);
const isActing = ref(false);
const actionError = ref('');
const isSelf = computed(() => props.action.user.id === currentUser.value?.id);
const resetDescription = computed(
  () =>
    `Send a password reset link to ${props.action.user.email}? The link expires in 30 minutes. The current password works until a new password is chosen.`,
);
const isOpen = computed({
  get: () => true,
  set: (isStillOpen) => {
    if (!isStillOpen && !isActing.value) emit('close');
  },
});

async function handleSubmit(): Promise<void> {
  isActing.value = true;
  actionError.value = '';
  try {
    await runAction();
  } catch (error) {
    actionError.value = apiErrorMessage(error, "That didn't work. Try again.");
    return;
  } finally {
    isActing.value = false;
  }
  await leaveWhenAccessLost();
}

async function runAction(): Promise<void> {
  const { kind, user } = props.action;
  if (kind === 'change-role') {
    await changeRole(user);
  } else if (kind === 'reset-password') {
    await $dashboardApi(`/users/${user.id}/password`, {
      method: 'PUT',
    });
    showToast(`Reset email queued for ${user.email}`);
  } else if (kind === 'company') {
    await $dashboardApi(`/users/${user.id}/company`, {
      method: 'PUT',
      body: companyBody({ brandName: brandName.value, brandLogo: brandLogo.value }),
    });
    if (isSelf.value && profile.value) {
      profile.value.brandName = brandName.value.trim();
      profile.value.brandLogo = brandLogo.value;
    }
    showToast('Company updated');
  } else {
    await $dashboardApi(`/users/${user.id}`, { method: 'DELETE' });
    showToast(`Deleted ${user.email}`);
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

async function leaveWhenAccessLost(): Promise<void> {
  const { kind, user } = props.action;
  if (kind === 'delete' && user.id === currentUser.value?.id) {
    currentUser.value = null;
    await navigateTo('/login');
    return;
  }
  if (!isMaintainer(currentUser.value)) {
    await navigateTo('/');
    return;
  }
  emit('done', props.action);
}
</script>

<template>
  <AppDialog
    v-if="action.kind === 'change-role'"
    v-model:open="isOpen"
    title="Change role"
    :description="`Choose what ${action.user.email} can manage. Maintainers manage the whole gateway. Tenants work in their own workspace.`"
  >
    <form class="form form--full-width-selects" @submit.prevent="handleSubmit">
      <div class="field">
        <span class="field__label">Role</span>
        <AppSelect v-model="changedRole" :options="userRoleOptions" label="Role" />
      </div>
      <p v-if="isSelf && changedRole === 'tenant'" class="dialog__description">
        You'll lose access to Users and gateway settings and return to your workspace.
      </p>
      <p v-if="actionError" class="form__error" role="alert">{{ actionError }}</p>
      <div class="dialog__actions">
        <button class="button" type="button" :disabled="isActing" @click="emit('close')">
          Cancel
        </button>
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
    v-else-if="action.kind === 'reset-password'"
    v-model:open="isOpen"
    title="Reset password"
    :description="resetDescription"
  >
    <form class="form form--full-width-selects" @submit.prevent="handleSubmit">
      <p v-if="actionError" class="form__error" role="alert">{{ actionError }}</p>
      <div class="dialog__actions">
        <button class="button" type="button" :disabled="isActing" @click="emit('close')">
          Cancel
        </button>
        <button class="button button--primary" type="submit" :disabled="isActing">
          Send reset link
        </button>
      </div>
    </form>
  </AppDialog>

  <AppDialog
    v-else-if="action.kind === 'company'"
    v-model:open="isOpen"
    title="Edit company"
    :description="action.user.email"
  >
    <form class="form" @submit.prevent="handleSubmit">
      <CompanyFields v-model:brand-name="brandName" v-model:brand-logo="brandLogo" />
      <p v-if="action.user.brandSlug" class="dialog__description">
        Permanent slug · {{ action.user.brandSlug }}
      </p>
      <p v-if="actionError" class="form__error" role="alert">{{ actionError }}</p>
      <div class="dialog__actions">
        <button type="button" class="button" :disabled="isActing" @click="emit('close')">
          Cancel
        </button>
        <button class="button button--primary" type="submit" :disabled="isActing">
          Save changes
        </button>
      </div>
    </form>
  </AppDialog>

  <AppDialog
    v-else
    v-model:open="isOpen"
    title="Delete User"
    :description="`Deleting ${action.user.email} permanently removes ${isSelf ? 'your' : 'their'} workspace, including API keys, integrations, models and provider accounts. Applications using those resources may stop working.`"
  >
    <p class="dialog__description">
      Usage logs, attempts and error captures are kept.
      {{ isSelf ? "You'll lose access immediately." : 'The user loses access immediately.' }} This
      can't be undone.
    </p>
    <p v-if="actionError" class="form__error" role="alert">{{ actionError }}</p>
    <div class="dialog__actions">
      <button class="button" type="button" :disabled="isActing" @click="emit('close')">
        Cancel
      </button>
      <button
        class="button button--danger"
        type="button"
        :disabled="isActing"
        @click="handleSubmit"
      >
        Delete User
      </button>
    </div>
  </AppDialog>
</template>
