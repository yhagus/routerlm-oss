<script setup lang="ts">
import { ArrowLeft } from '@lucide/vue';

definePageMeta({ layout: 'auth' });
useHead({ title: 'Forgot password' });
const { $dashboardApi } = useNuxtApp();
const email = ref('');
const sending = ref(false);
const sent = ref(false);
const error = ref('');
async function requestReset() {
  sending.value = true;
  error.value = '';
  try {
    await $dashboardApi('/auth/forgot-password', { method: 'POST', body: { email: email.value } });
    sent.value = true;
  } catch {
    error.value = 'Unable to submit a request right now. Please try again later.';
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div class="page-view">
    <div class="auth-heading">
      <h1>{{ sent ? 'Check your email' : 'Forgot password?' }}</h1>
      <p v-if="sent" role="status">
        If an account matches that email, you'll receive a link to choose a new password. The link
        expires in 30 minutes.
      </p>
      <p v-else>We'll email you a link to choose a new password.</p>
    </div>
    <form v-if="!sent" class="form" @submit.prevent="requestReset">
      <label class="field"
        ><span class="field__label">Email</span
        ><input
          class="text-input"
          v-model="email"
          autocomplete="email"
          placeholder="you@company.com"
          type="email"
          required
      /></label>
      <p v-if="error" role="alert" class="form__error">{{ error }}</p>
      <button class="button button--primary form__submit" type="submit" :disabled="sending">
        {{ sending ? 'Sending…' : 'Send reset link' }}
      </button>
    </form>
    <NuxtLink to="/login" class="button" :class="{ 'button--primary': sent }"
      ><ArrowLeft :size="16" aria-hidden="true" />Back to sign in</NuxtLink
    >
  </div>
</template>
