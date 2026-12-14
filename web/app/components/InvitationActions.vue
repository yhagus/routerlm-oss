<script setup lang="ts">
import { Send, Ban } from '@lucide/vue';
import { emailSetupHint, type Invitation } from '~/lib/users';
import { apiErrorMessage } from '~/lib/api';
import type { RowAction } from '~/components/RowActionsMenu.vue';

const props = defineProps<{ invitation: Invitation; emailEnabled: boolean }>();
const emit = defineEmits<{ done: [] }>();
const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
type Action = 'resend' | 'revoke';
const action = ref<Action | null>(null);
const error = ref('');
const busy = ref(false);
const actions = computed<RowAction<Action>[]>(() => [
  {
    id: 'resend',
    label: props.invitation.deliveryStatus === 'failed' ? 'Retry delivery' : 'Resend invitation',
    icon: Send,
    isDisabled: !props.emailEnabled,
    hint: props.emailEnabled ? undefined : emailSetupHint,
  },
  { id: 'revoke', label: 'Revoke invitation', icon: Ban, isDestructive: true },
]);
function select(next: Action | null) {
  if (busy.value) return;
  error.value = '';
  action.value = next;
}
async function submit() {
  busy.value = true;
  error.value = '';
  const path = '/invitations/' + props.invitation.id;
  try {
    if (action.value === 'resend') {
      await $dashboardApi(path + '/resend', { method: 'POST' });
      showToast('Invitation queued');
    } else {
      await $dashboardApi(path, { method: 'DELETE' });
      showToast('Invitation revoked');
    }
    action.value = null;
    emit('done');
  } catch (cause) {
    error.value = apiErrorMessage(cause, 'Unable to update invitation.');
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div class="row-actions">
    <RowActionsMenu
      :label="'Actions for ' + invitation.email"
      :actions="actions"
      @select="select"
    />
    <AppDialog
      v-if="action"
      :open="true"
      :title="action === 'resend' ? 'Resend invitation' : 'Revoke invitation'"
      :description="
        action === 'resend'
          ? 'Send a new invitation to ' + invitation.email + '?'
          : 'The invitation for ' + invitation.email + ' will stop working immediately.'
      "
      @update:open="!$event && select(null)"
    >
      <p v-if="error" class="form__error" role="alert">{{ error }}</p>
      <div class="dialog__actions">
        <button type="button" class="button" :disabled="busy" @click="select(null)">Cancel</button>
        <button
          type="button"
          class="button"
          :class="action === 'resend' ? 'button--primary' : 'button--danger'"
          :disabled="busy"
          @click="submit"
        >
          {{ action === 'resend' ? 'Resend invitation' : 'Revoke invitation' }}
        </button>
      </div>
    </AppDialog>
  </div>
</template>
