<script setup lang="ts">
const route = useRoute();
</script>

<template>
  <main class="auth-screen">
    <div class="auth-card" :class="{ 'auth-card--wide': route.meta.wideAuthCard === true }">
      <div class="brand">
        <span class="brand__mark">R</span><span>router<span>lm</span></span>
      </div>
      <slot />
    </div>
  </main>
</template>
