<script setup lang="ts">
import { Download } from '@lucide/vue';

const props = defineProps<{ videoId: string; prompt: string; fileName: string }>();

const content = useVideoContentUrl(() => props.videoId);
</script>

<template>
  <p v-if="content.kind === 'loading'" class="exchange__note">Loading the video…</p>
  <p v-else-if="content.kind === 'failed'" class="exchange__error" role="alert">
    <span class="status-badge status-badge--bad">Error</span>
    The video could not be loaded.
  </p>
  <div v-else class="video-result">
    <video controls preload="metadata" :src="content.url" :aria-label="`Video for: ${prompt}`" />
    <a class="button button--quiet" :href="content.url" :download="fileName">
      <Download :size="14" /> Download
    </a>
  </div>
</template>
