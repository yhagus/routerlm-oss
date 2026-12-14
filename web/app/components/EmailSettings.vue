<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import { apiErrorMessage } from '~/lib/api';
import { dateTimeFormat } from '~/lib/dateFormats';

interface MailSettings {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  encryption: 'starttls' | 'tls' | 'none';
  hasPassword: boolean;
  senderName: string;
  senderEmail: string;
  dashboardUrl: string;
}
interface EmailLog {
  id: string;
  kind: 'invitation' | 'reset' | 'changed' | 'test';
  email: string;
  status: 'failed' | 'queued' | 'sent';
  attempts: number;
  sentAt: string | null;
  createdAt: string;
  error: string | null;
}
const kinds = {
  invitation: 'User invitation',
  reset: 'Password reset',
  changed: 'Password changed',
  test: 'Test email',
};
const encryptionOptions: { value: MailSettings['encryption']; label: string }[] = [
  { value: 'starttls', label: 'STARTTLS' },
  { value: 'tls', label: 'TLS' },
  { value: 'none', label: 'None' },
];
const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const { data: saved, error: loadError, refresh } = useDashboardApi<MailSettings>('/mail/settings');
const {
  data: logs,
  error: logError,
  refresh: refreshLogs,
} = useDashboardApi<EmailLog[]>('/mail/logs');
const form = ref<MailSettings>();
const password = ref('');
const busy = ref(false);
const message = ref('');
const clearPassword = ref(false);
const emailEnabled = useState<boolean>('email-enabled');
watch(
  saved,
  (value) => {
    if (value) form.value = { ...value };
  },
  { immediate: true },
);
const dirty = computed(
  () =>
    password.value !== '' ||
    clearPassword.value ||
    JSON.stringify(saved.value) !== JSON.stringify(form.value),
);
async function submit(action: 'save' | 'test' | 'retry', id?: string) {
  if (!form.value || busy.value) return;
  busy.value = true;
  message.value = '';
  try {
    if (action === 'save') {
      const { hasPassword: _hasPassword, ...values } = form.value;
      const result = await $dashboardApi<MailSettings>('/mail/settings', {
        method: 'PUT',
        body: { ...values, password: clearPassword.value ? '' : password.value || undefined },
      });
      saved.value = result;
      form.value = { ...result };
      emailEnabled.value = result.enabled;
      password.value = '';
      clearPassword.value = false;
      showToast('Email settings saved');
    } else {
      await $dashboardApi(action === 'test' ? '/mail/test' : '/mail/logs/' + id + '/retry', {
        method: 'POST',
      });
      showToast(action === 'test' ? 'Test email queued for your address' : 'Notification queued');
      await refreshLogs();
    }
  } catch (error) {
    message.value = apiErrorMessage(error, 'Could not complete the email request.');
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section class="panel settings-panel" aria-labelledby="email-settings-heading">
    <div class="panel-heading">
      <div>
        <h2 id="email-settings-heading">Email settings</h2>
        <p>Send invitations and password recovery links from this gateway.</p>
      </div>
    </div>
    <div v-if="loadError" class="settings-panel__body">
      <p role="alert" class="form__error">Couldn't load email settings.</p>
      <button class="button" @click="refresh()">Try again</button>
    </div>
    <AppSpinner v-else-if="!form" label="Loading email settings" />
    <form v-else class="settings-panel__form" @submit.prevent="submit('save')">
      <div class="settings-panel__body">
        <label class="check-field"
          ><input v-model="form.enabled" type="checkbox" role="switch" /> Enable email
          delivery</label
        >
        <div class="mail-fields">
          <label class="field"
            ><span class="field__label">SMTP host</span
            ><input
              v-model.trim="form.host"
              class="text-input"
              placeholder="smtp.example.com"
              :required="form.enabled"
          /></label>
          <label class="field"
            ><span class="field__label">Port</span
            ><input
              v-model.number="form.port"
              type="number"
              class="text-input"
              min="1"
              max="65535"
              required
          /></label>
          <div class="field">
            <span class="field__label">Encryption</span
            ><AppSelect v-model="form.encryption" label="Encryption" :options="encryptionOptions" />
          </div>
          <label class="field"
            ><span class="field__label">Username</span
            ><input v-model="form.username" class="text-input" autocomplete="off"
          /></label>
          <label class="field"
            ><span class="field__label">SMTP password</span
            ><input
              v-model="password"
              class="text-input text-input--masked"
              autocomplete="off"
              spellcheck="false"
              :disabled="clearPassword"
              :placeholder="form.hasPassword ? 'Saved · enter to replace' : 'Optional'"
          /></label>
          <label v-if="form.hasPassword" class="check-field"
            ><input v-model="clearPassword" type="checkbox" />Clear saved password</label
          >
          <label class="field"
            ><span class="field__label">Sender name</span
            ><input v-model.trim="form.senderName" class="text-input" :required="form.enabled"
          /></label>
          <label class="field"
            ><span class="field__label">Sender email</span
            ><input
              v-model.trim="form.senderEmail"
              type="email"
              class="text-input"
              :required="form.enabled"
          /></label>
          <label class="field"
            ><span class="field__label">Dashboard URL</span
            ><input
              v-model.trim="form.dashboardUrl"
              type="url"
              placeholder="https://router.example.com"
              class="text-input"
              :required="form.enabled"
          /></label>
        </div>
        <p v-if="message" role="alert" class="form__error">{{ message }}</p>
      </div>
      <div class="settings-panel__footer">
        <button
          type="button"
          class="button"
          :disabled="busy || dirty || !saved?.enabled"
          @click="submit('test')"
        >
          Send test email
        </button>
        <button class="button button--primary" :disabled="busy || !dirty">Save changes</button>
      </div>
    </form>
  </section>
  <section class="panel settings-panel" aria-labelledby="email-log-heading">
    <div class="panel-heading">
      <div>
        <h2 id="email-log-heading">Email logs</h2>
        <p>Delivery attempts in the past 30 days.</p>
      </div>
      <button class="button" @click="refreshLogs()">Refresh</button>
    </div>
    <div class="settings-panel__body">
      <p v-if="logError" role="alert" class="form__error">Couldn't load email logs.</p>
      <AppSpinner v-else-if="!logs" label="Loading email logs" />
      <p v-else-if="!logs.length" class="settings-panel__meta">No email requests yet.</p>
      <div v-else class="mail-history">
        <table>
          <thead>
            <tr>
              <th>Recipient</th>
              <th>Type</th>
              <th>Status</th>
              <th>Attempts</th>
              <th>Sent at</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in logs" :key="item.id">
              <td>{{ item.email }}</td>
              <td>{{ kinds[item.kind] }}</td>
              <td>{{ item.status }}</td>
              <td>{{ item.attempts }}</td>
              <td>{{ item.sentAt ? dateTimeFormat.format(new Date(item.sentAt)) : '—' }}</td>
              <td>
                {{ item.error }}
                <button
                  v-if="item.status === 'failed' && item.kind === 'changed'"
                  class="button"
                  :disabled="busy || !saved?.enabled"
                  @click="submit('retry', item.id)"
                >
                  Retry
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>
<style scoped>
.mail-fields {
  display: grid;
  width: 100%;
  gap: 14px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
  margin-top: 8px;
}
.mail-history {
  width: 100%;
  overflow: auto;
  max-height: 420px;
}
.mail-history table {
  width: 100%;
  font-size: 13px;
  text-align: left;
  border-collapse: collapse;
}
.mail-history td,
.mail-history th {
  padding: 10px 12px;
  border-bottom: 1px solid var(--line-soft);
  white-space: nowrap;
}
.mail-history th {
  color: var(--faint);
  font-size: 12px;
}
.settings-panel__footer {
  flex-wrap: wrap;
}
</style>
