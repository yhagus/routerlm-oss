<script setup lang="ts">
import { useDocumentVisibility } from '@vueuse/core';

const GATEWAY = { x: 1200, y: 820 };
const CLIENTS = [120, 330, 560, 820, 990];
const PROVIDERS = [240, 500, 760, 930];
const PROVIDER_X = 1572;

function inbound(y: number): string {
  return `M -40 ${y} C 620 ${y}, 820 ${GATEWAY.y}, ${GATEWAY.x} ${GATEWAY.y}`;
}
function outbound(y: number): string {
  return `C 1380 ${GATEWAY.y}, 1360 ${y}, ${PROVIDER_X} ${y}`;
}

const routes = [
  ...CLIENTS.map((y) => inbound(y)),
  ...PROVIDERS.map((y) => `M ${GATEWAY.x} ${GATEWAY.y} ${outbound(y)} L 1640 ${y}`),
];
const packets = [
  { from: 330, to: 240, duration: 17, delay: -3 },
  { from: 820, to: 760, duration: 23, delay: -14 },
  { from: 120, to: 930, duration: 29, delay: -21 },
  { from: 990, to: 500, duration: 31, delay: -8 },
].map(({ from, to, duration, delay }) => ({
  path: `${inbound(from)} ${outbound(to)}`,
  duration,
  delay,
}));

const visibility = useDocumentVisibility();
</script>

<template>
  <svg
    class="route-field"
    :class="{ 'route-field--paused': visibility === 'hidden' }"
    viewBox="0 0 1600 1000"
    preserveAspectRatio="xMidYMid slice"
    aria-hidden="true"
    focusable="false"
  >
    <g class="route-field__routes">
      <path v-for="(d, index) in routes" :key="index" :d="d" />
    </g>
    <g class="route-field__packets">
      <path
        v-for="(packet, index) in packets"
        :key="index"
        :d="packet.path"
        pathLength="100"
        :style="{ animationDuration: `${packet.duration}s`, animationDelay: `${packet.delay}s` }"
      />
    </g>
    <g class="route-field__nodes">
      <circle
        v-for="y in PROVIDERS"
        :key="y"
        class="route-field__provider"
        :cx="PROVIDER_X"
        :cy="y"
        r="4"
      />
      <circle class="route-field__halo" :cx="GATEWAY.x" :cy="GATEWAY.y" r="26" />
      <circle class="route-field__gateway" :cx="GATEWAY.x" :cy="GATEWAY.y" r="6" />
    </g>
  </svg>
</template>

<style scoped>
.route-field {
  position: fixed;
  inset: 0;
  z-index: -1;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.route-field path {
  fill: none;
  vector-effect: non-scaling-stroke;
}
.route-field__routes path {
  stroke: var(--line);
  stroke-width: 1;
}
.route-field__packets path {
  stroke: var(--muted);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-dasharray: 4 96;
  stroke-dashoffset: 4;
  opacity: 0.45;
  animation: route-field-travel linear infinite;
}
.route-field--paused .route-field__packets path {
  animation-play-state: paused;
}
.route-field__nodes circle {
  vector-effect: non-scaling-stroke;
}
.route-field__provider,
.route-field__gateway {
  fill: var(--paper);
  stroke: var(--line);
  stroke-width: 1.5;
}
.route-field__gateway {
  stroke: var(--muted);
  stroke-opacity: 0.5;
}
.route-field__halo {
  fill: none;
  stroke: var(--line);
  stroke-width: 1;
  stroke-dasharray: 2 4;
  transform-box: fill-box;
  transform-origin: center;
  animation: route-field-turn 90s linear infinite;
}
.route-field--paused .route-field__halo {
  animation-play-state: paused;
}
@keyframes route-field-travel {
  to {
    stroke-dashoffset: -100;
  }
}
@keyframes route-field-turn {
  to {
    transform: rotate(1turn);
  }
}
@media (prefers-reduced-motion: reduce) {
  .route-field__packets {
    display: none;
  }
  .route-field__halo {
    animation: none;
  }
}
</style>
