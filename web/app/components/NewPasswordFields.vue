<script setup lang="ts">
import { MIN_PASSWORD_LENGTH, type Language } from '~/lib/users';

const props = defineProps<{ language?: Language }>();
const id = computed(() => props.language === 'id');
const password = defineModel<string>({ required: true });
const confirmation = ref('');
const input = useTemplateRef<HTMLInputElement>('input');
watchEffect(() => {
  const mismatch = id.value ? 'Kata sandi tidak cocok.' : 'Passwords do not match.';
  input.value?.setCustomValidity(password.value === confirmation.value ? '' : mismatch);
});
</script>

<template>
  <label class="field">
    <span class="field__label">{{ id ? 'Kata sandi baru' : 'New password' }}</span>
    <input
      class="text-input"
      v-model="password"
      type="password"
      autocomplete="new-password"
      required
      :minlength="MIN_PASSWORD_LENGTH"
    />
    <small class="user-hint"
      >{{ id ? 'Minimal' : 'At least' }} {{ MIN_PASSWORD_LENGTH }}
      {{ id ? 'karakter.' : 'characters.' }}</small
    >
  </label>
  <label class="field">
    <span class="field__label">{{ id ? 'Konfirmasi kata sandi' : 'Confirm password' }}</span>
    <input
      ref="input"
      class="text-input"
      v-model="confirmation"
      type="password"
      autocomplete="new-password"
      required
    />
  </label>
</template>
