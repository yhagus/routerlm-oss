<script setup lang="ts">
import type { Language } from '~/lib/users';
const language = defineModel<Language>({ required: true });
</script>
<template>
  <div class="segmented" role="group" :aria-label="language === 'id' ? 'Bahasa' : 'Language'">
    <button
      v-for="code in ['en', 'id'] as const"
      :key="code"
      type="button"
      class="segmented__option"
      :lang="code"
      :aria-label="code === 'id' ? 'Bahasa Indonesia' : 'English'"
      :aria-pressed="language === code"
      @click="language = code"
    >
      {{ code.toUpperCase() }}
    </button>
  </div>
</template>
