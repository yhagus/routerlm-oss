<script setup lang="ts">
import { apiErrorMessage } from '~/lib/api';

const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const profile = useUserProfile();
const currentPassword = ref('');
const password = ref('');
const saving = ref(false);
const error = ref('');
const revision = ref(0);
async function changePassword() {
  saving.value = true;
  error.value = '';
  try {
    await $dashboardApi('/profile/password', {
      method: 'POST',
      body: { password: password.value, currentPassword: currentPassword.value },
    });
    password.value = '';
    currentPassword.value = '';
    revision.value += 1;
    if (profile.value?.mustChangePassword) {
      profile.value.mustChangePassword = false;
      await navigateTo('/');
    } else showToast('Password changed');
  } catch (cause) {
    error.value = apiErrorMessage(cause, "Couldn't change password.");
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="setup-panel account-panel" @submit.prevent="changePassword">
    <h2 class="field__label">Security</h2>
    <label class="field"
      ><span class="field__label">Current password</span>
      <input
        v-model="currentPassword"
        class="text-input"
        type="password"
        required
        autocomplete="current-password"
      />
    </label>
    <NewPasswordFields v-model="password" :key="revision" />
    <p class="dialog__description">Changing your password signs you out on other devices.</p>
    <p v-if="error" class="form__error" role="alert">{{ error }}</p>
    <div class="dialog__actions">
      <button class="button button--primary" type="submit" :disabled="saving">
        Change password
      </button>
    </div>
  </form>
</template>
