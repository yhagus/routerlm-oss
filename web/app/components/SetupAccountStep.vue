<script setup lang="ts">
import { ArrowRight, CircleAlert } from '@lucide/vue';
import { ref } from 'vue';
import type { Credentials } from '~/components/CredentialsForm.vue';
import { MIN_PASSWORD_LENGTH, type Brand } from '~/lib/users';

defineProps<{ isSubmitting: boolean; errorMessage: string }>();
const emit = defineEmits<{ submit: [credentials: Credentials & Brand] }>();

const email = ref('');
const password = ref('');
const brandName = ref('');
const brandLogo = ref<string | null>(null);
</script>

<template>
  <form
    class="setup-step"
    @submit.prevent="emit('submit', { email: email.trim(), password, brandName, brandLogo })"
  >
    <div class="setup-step__heading">
      <h1>Create your account</h1>
      <p>You'll sign in to RouterLM with it. You can add more Users later.</p>
    </div>

    <div class="setup-panel account-panel">
      <CompanyFields v-model:brand-name="brandName" v-model:brand-logo="brandLogo" />
      <label class="field">
        <span class="field__label">Email</span>
        <input
          v-model="email"
          class="text-input"
          type="email"
          autocomplete="email"
          placeholder="you@company.com"
          required
        />
      </label>
      <label class="field">
        <span class="field__label">Password</span>
        <input
          v-model="password"
          class="text-input"
          type="password"
          autocomplete="new-password"
          :minlength="MIN_PASSWORD_LENGTH"
          required
        />
      </label>
      <p class="setup-meta" :class="{ 'setup-meta--bad': errorMessage }" aria-live="polite">
        <template v-if="errorMessage">
          <CircleAlert :size="13" aria-hidden="true" /><span role="alert">{{ errorMessage }}</span>
        </template>
        <span v-else>At least {{ MIN_PASSWORD_LENGTH }} characters.</span>
      </p>
    </div>

    <div class="setup-step__actions">
      <button
        class="button button--primary setup-step__next"
        type="submit"
        :disabled="isSubmitting"
      >
        {{ isSubmitting ? 'Creating…' : 'Create account' }}
        <ArrowRight :size="14" aria-hidden="true" />
      </button>
    </div>
  </form>
</template>
