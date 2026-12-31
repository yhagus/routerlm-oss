<script setup lang="ts">
import { companyBody } from '~/lib/companyBody';
import type { Language, User } from '~/lib/users';
import { apiErrorMessage } from '~/lib/api';
definePageMeta({ layout: 'auth' });
const route = useRoute();
const token = typeof route.query.token === 'string' ? route.query.token : '';
const { $dashboardApi } = useNuxtApp();
const currentUser = useCurrentUser();
const profile = useUserProfile();
const brandName = ref('');
const brandLogo = ref<string | null>(null);
const password = ref('');
const saving = ref(false);
const error = ref('');
const { data, error: loadError } = useDashboardApi<{ email: string; language: Language }>(
  '/auth/invitation',
  { query: { token } },
);
const id = computed(() => (data.value?.language ?? route.query.lang) === 'id');
useAuthLanguage(() => (id.value ? 'id' : 'en'));
const title = computed(() => (id.value ? 'Lengkapi akun Anda' : 'Complete your account'));
useHead({ title, meta: [{ name: 'referrer', content: 'no-referrer' }] });
async function accept() {
  saving.value = true;
  error.value = '';
  try {
    currentUser.value = await $dashboardApi<User>('/auth/accept-invitation', {
      method: 'POST',
      body: companyBody({
        token,
        password: password.value,
        brandName: brandName.value,
        brandLogo: brandLogo.value,
      }),
    });
    profile.value = null;
    await navigateTo('/', { replace: true });
  } catch (cause) {
    error.value = id.value
      ? 'Gagal membuat akun. Periksa isian atau minta undangan baru.'
      : apiErrorMessage(
          cause,
          'Could not accept invitation. Check your details or request a new invitation.',
        );
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="page-view" :lang="id ? 'id' : 'en'">
    <div class="auth-heading">
      <h1>{{ title }}</h1>
      <p v-if="loadError" role="alert">
        {{
          id
            ? 'Undangan tidak tersedia. Minta undangan baru dari Maintainer.'
            : 'Invitation unavailable. Ask your Maintainer for a new invitation.'
        }}
      </p>
      <p v-else-if="data">
        {{
          id
            ? 'Nama brand Anda menentukan slug permanen perusahaan.'
            : 'Your brand name determines your permanent company slug.'
        }}
      </p>
    </div>
    <form v-if="data" class="form" @submit.prevent="accept">
      <label class="field"
        ><span class="field__label">Email</span
        ><input class="text-input" :value="data.email" readonly autocomplete="username"
      /></label>
      <CompanyFields
        v-model:brand-name="brandName"
        v-model:brand-logo="brandLogo"
        :language="data.language"
      />
      <NewPasswordFields v-model="password" :language="data.language" />
      <p v-if="error" class="form__error" role="alert">{{ error }}</p>
      <button class="button button--primary form__submit" type="submit" :disabled="saving">
        {{ id ? 'Selesaikan penyiapan' : 'Complete setup' }}
      </button>
    </form>
    <NuxtLink v-else-if="loadError" to="/login" class="button button--primary">{{
      id ? 'Masuk' : 'Sign in'
    }}</NuxtLink>
    <AppSpinner v-else :label="id ? 'Memeriksa undangan…' : 'Checking invitation…'" />
  </div>
</template>
