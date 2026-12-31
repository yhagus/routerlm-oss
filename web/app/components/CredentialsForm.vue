<script setup lang="ts">
import { ArrowRight, Eye, EyeOff } from '@lucide/vue';
import { ref, useId } from 'vue';
import { MIN_PASSWORD_LENGTH } from '~/lib/users';

export interface Credentials {
  email: string;
  password: string;
}

const props = defineProps<{
  submitLabel: string;
  passwordAutocomplete: 'current-password' | 'new-password';
  isSubmitting: boolean;
  errorMessage: string;
}>();
const emit = defineEmits<{ submit: [credentials: Credentials] }>();

const passwordId = useId();
const visible = ref(false);
const email = ref('');
const password = ref('');
const minPasswordLength =
  props.passwordAutocomplete === 'new-password' ? MIN_PASSWORD_LENGTH : undefined;
</script>

<template>
  <form class="form" @submit.prevent="emit('submit', { email, password })">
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
    <div class="field">
      <div class="field__label-row">
        <label :for="passwordId" class="field__label">Password</label>
        <slot />
      </div>
      <div class="auth-password">
        <input
          :id="passwordId"
          v-model="password"
          class="text-input"
          :type="visible ? 'text' : 'password'"
          :autocomplete="passwordAutocomplete"
          :minlength="minPasswordLength"
          placeholder="Enter your password"
          required
        />
        <button
          type="button"
          :aria-label="visible ? 'Hide password' : 'Show password'"
          @click="visible = !visible"
        >
          <component :is="visible ? EyeOff : Eye" :size="18" aria-hidden="true" />
        </button>
      </div>
    </div>
    <p v-if="errorMessage" class="form__error" role="alert">{{ errorMessage }}</p>
    <button class="button button--primary form__submit" type="submit" :disabled="isSubmitting">
      {{ submitLabel }}
      <ArrowRight v-if="!isSubmitting" :size="17" aria-hidden="true" />
    </button>
  </form>
</template>
