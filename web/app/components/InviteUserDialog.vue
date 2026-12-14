<script setup lang="ts">
import { apiErrorMessage } from '~/lib/api';
const emit = defineEmits<{ close: []; done: [] }>();
const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const email = ref('');
const error = ref('');
const busy = ref(false);
async function invite() {
  busy.value = true;
  error.value = '';
  try {
    await $dashboardApi('/invitations', { method: 'POST', body: { email: email.value } });
    showToast('Invitation queued for ' + email.value);
    emit('done');
  } catch (cause) {
    error.value = apiErrorMessage(cause, 'Unable to send invitation.');
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <AppDialog
    :open="true"
    title="Invite User"
    description="They’ll have 7 days to set up a Tenant workspace and choose their own password."
    @update:open="!$event && !busy && emit('close')"
  >
    <form class="form" @submit.prevent="invite">
      <label class="field"
        ><span class="field__label">Email</span
        ><input class="text-input" v-model="email" type="email" autocomplete="off" required
      /></label>
      <p v-if="error" class="form__error" role="alert">{{ error }}</p>
      <div class="dialog__actions">
        <button class="button" type="button" :disabled="busy" @click="emit('close')">Cancel</button>
        <button class="button button--primary" type="submit" :disabled="busy">
          Send invitation
        </button>
      </div>
    </form>
  </AppDialog>
</template>
