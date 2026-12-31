<script setup lang="ts">
import { ArrowUpRight, BookOpen, Monitor, Moon, Sun } from '@lucide/vue';

const route = useRoute();
const language = provideAuthLanguage();
const { preference, nextPreference, nextLabel, cycle } = useTheme();
const themes = { system: 'Tema sistem', light: 'Tema terang', dark: 'Tema gelap' };
const themeLabel = computed(() =>
  language.value === 'id' ? themes[nextPreference.value] : nextLabel.value,
);
const themeIcons = { system: Monitor, dark: Moon, light: Sun };
</script>

<template>
  <main class="auth-screen" :lang="language">
    <header class="brand">
      <span class="brand__mark" aria-hidden="true">R</span><span>router<span>lm</span></span>
    </header>
    <div class="auth-form" :class="{ 'auth-form--wide': route.meta.wideAuthCard === true }">
      <slot />
    </div>
    <footer class="auth-footer">
      <NuxtLink :to="language === 'id' ? '/id/docs' : '/docs'" target="_blank" rel="noreferrer">
        <BookOpen :size="16" aria-hidden="true" />
        {{ language === 'id' ? 'Dokumentasi' : 'Documentation' }}
        <ArrowUpRight :size="14" aria-hidden="true" />
      </NuxtLink>
      <button
        class="icon-button"
        type="button"
        :aria-label="themeLabel"
        :title="themeLabel"
        @click="cycle"
      >
        <component :is="themeIcons[preference]" :size="17" aria-hidden="true" />
      </button>
    </footer>
    <AuthArtwork :language="language" />
  </main>
</template>

<style src="~/assets/css/auth.css"></style>
