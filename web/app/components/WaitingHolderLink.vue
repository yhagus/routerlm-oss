<script setup lang="ts">
import { computed } from 'vue';
import { holderLabel, holderLink, type WaitingHolder } from '~/lib/waitingRequests';

import { pathInWorkspace } from '~/lib/workspaceScope';
const current = useCurrentUser();
const props = defineProps<{ holder: WaitingHolder; userId?: string | null }>();

const workspacePath = useWorkspacePath();

const label = computed(() => holderLabel(props.holder));
const link = computed(() => {
  const holderPath = holderLink(props.holder);
  if (holderPath && props.userId && props.userId !== current.value?.id)
    return pathInWorkspace(props.userId, holderPath);
  return holderPath === undefined ? undefined : workspacePath(holderPath);
});
</script>

<template>
  <NuxtLink v-if="link" :to="link">{{ label }}</NuxtLink>
  <span v-else>{{ label }}</span>
</template>
