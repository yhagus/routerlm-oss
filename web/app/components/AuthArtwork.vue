<script setup lang="ts">
import { Pause, Play } from '@lucide/vue';
import {
  useDocumentVisibility,
  useElementVisibility,
  useMediaQuery,
  useResizeObserver,
} from '@vueuse/core';
import type { createArtwork } from '~/lib/authArtwork';
import type { Language } from '~/lib/users';

const props = defineProps<{ language: Language }>();
const canvas = useTemplateRef('canvas');
const route = useRoute();
const visibility = useDocumentVisibility();
const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
const inView = useElementVisibility(canvas);
const failed = ref(false);
const paused = ref(false);
const playing = computed(
  () => !paused.value && inView.value && !reduceMotion.value && visibility.value === 'visible',
);
const label = computed(() => {
  if (props.language === 'id') return paused.value ? 'Putar animasi' : 'Jeda animasi';
  return paused.value ? 'Play animation' : 'Pause animation';
});
const art = shallowRef<ReturnType<typeof createArtwork>>();

watch(canvas, async (element, _, onCleanup) => {
  if (!element) return;
  let cancelled = false;
  onCleanup(() => {
    cancelled = true;
    art.value?.dispose();
    art.value = undefined;
  });
  try {
    const context = element.getContext('webgl2', { antialias: true, alpha: true });
    if (!context) {
      failed.value = true;
      return;
    }
    const { createArtwork } = await import('~/lib/authArtwork');
    if (cancelled) return;
    art.value = createArtwork(element, context);
    art.value.resize();
  } catch {
    failed.value = true;
  }
});

useResizeObserver(canvas, () => art.value?.resize());
watchEffect(() => art.value?.play(playing.value));
watch(
  () => route.path,
  () => {
    if (playing.value) art.value?.transition();
  },
);

function move(event: PointerEvent) {
  if (!art.value || !canvas.value || !playing.value || event.pointerType === 'touch') return;
  art.value.pointer.x = (event.offsetX / canvas.value.clientWidth - 0.5) * 0.46;
  art.value.pointer.y = (event.offsetY / canvas.value.clientHeight - 0.5) * 0.38;
}

function reset() {
  if (!art.value) return;
  art.value.pointer.x = 0;
  art.value.pointer.y = 0;
}
</script>

<template>
  <div class="auth-art">
    <div v-if="failed || reduceMotion" class="auth-art__still" aria-hidden="true" />
    <canvas
      v-else
      ref="canvas"
      aria-hidden="true"
      @webglcontextlost="failed = true"
      @pointermove="move"
      @pointerleave="reset"
    />
    <button v-if="art" type="button" :aria-label="label" :title="label" @click="paused = !paused">
      <component :is="paused ? Play : Pause" :size="16" fill="currentColor" aria-hidden="true" />
    </button>
  </div>
</template>
