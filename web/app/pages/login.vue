<script setup lang="ts">
import { ref } from 'vue';
import type { Credentials } from '~/components/CredentialsForm.vue';
import { apiErrorMessage } from '~/lib/api';
import type { User } from '~/lib/users';

definePageMeta({ layout: 'auth' });
useHead({ title: 'Sign in' });

const route = useRoute();
const emailEnabled = useState<boolean>('email-enabled');
const currentUser = useCurrentUser();
const { $dashboardApi } = useNuxtApp();
const isSubmitting = ref(false);
const errorMessage = ref('');

function redirectTarget(): string {
  const redirect = route.query.redirect;
  const isLocalPath =
    typeof redirect === 'string' &&
    redirect.startsWith('/') &&
    !redirect.startsWith('//') &&
    !redirect.includes('\\');
  return isLocalPath ? redirect : '/';
}

async function signIn(credentials: Credentials): Promise<void> {
  isSubmitting.value = true;
  errorMessage.value = '';
  try {
    currentUser.value = await $dashboardApi<User>('/auth/login', {
      method: 'POST',
      body: credentials,
    });
    await navigateTo(redirectTarget());
  } catch (error) {
    errorMessage.value = apiErrorMessage(error, "Couldn't sign in. Try again.");
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="page-view">
    <div class="auth-heading">
      <h1>Sign in</h1>
      <p>Use your workspace email and password.</p>
    </div>
    <CredentialsForm
      :submit-label="isSubmitting ? 'Signing in…' : 'Sign in'"
      password-autocomplete="current-password"
      :is-submitting="isSubmitting"
      :error-message="errorMessage"
      @submit="signIn"
    >
      <NuxtLink v-if="emailEnabled" to="/forgot-password">Forgot password?</NuxtLink>
    </CredentialsForm>
  </div>
</template>
