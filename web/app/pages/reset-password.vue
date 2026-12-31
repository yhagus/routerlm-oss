<script setup lang="ts">
import { apiErrorMessage } from '~/lib/api';
definePageMeta({ layout: 'auth' });
const route = useRoute();
const id = route.query.lang === 'id';
useAuthLanguage(() => (id ? 'id' : 'en'));
const title = id ? 'Atur kata sandi baru' : 'Set new password';
useHead({ title, meta: [{ name: 'referrer', content: 'no-referrer' }] });
const { $dashboardApi } = useNuxtApp();
const currentUser = useCurrentUser();
const profile = useUserProfile();
const password = ref('');
const saving = ref(false);
const done = ref(false);
const error = ref('');
async function reset() {
  saving.value = true;
  error.value = '';
  try {
    await $dashboardApi('/auth/reset-password', {
      method: 'POST',
      body: { token: route.query.token, password: password.value },
    });
    currentUser.value = undefined;
    profile.value = null;
    password.value = '';
    done.value = true;
  } catch (cause) {
    error.value = id
      ? 'Gagal mengatur kata sandi. Minta tautan baru.'
      : apiErrorMessage(cause, 'Could not reset password. Request a new link.');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="page-view" :lang="id ? 'id' : 'en'">
    <div class="auth-heading">
      <h1>{{ title }}</h1>
      <p v-if="done" role="status">
        {{
          id
            ? 'Kata sandi berhasil diubah. Silakan masuk kembali.'
            : 'Password changed. Sign in with your new password.'
        }}
      </p>
      <p v-else>
        {{
          id
            ? 'Perubahan ini akan mengakhiri semua sesi Anda.'
            : 'This signs you out on all devices.'
        }}
      </p>
    </div>
    <form v-if="!done" class="form" @submit.prevent="reset">
      <NewPasswordFields v-model="password" :language="id ? 'id' : 'en'" />
      <p v-if="error" class="form__error" role="alert">{{ error }}</p>
      <button class="button button--primary form__submit" type="submit" :disabled="saving">
        {{ title }}
      </button>
    </form>
    <NuxtLink v-if="error" to="/forgot-password" class="button">{{
      id ? 'Minta tautan baru' : 'Request a new link'
    }}</NuxtLink>
    <NuxtLink to="/login" class="button" :class="{ 'button--primary': done }">{{
      id ? 'Masuk' : 'Sign in'
    }}</NuxtLink>
  </div>
</template>
