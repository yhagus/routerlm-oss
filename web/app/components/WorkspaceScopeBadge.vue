<script setup lang="ts">
import { isGlobal, type WorkspaceEntry } from '~/lib/upstream';

const props = defineProps<{ entry: WorkspaceEntry }>();

const isGlobalEntry = computed(() => isGlobal(props.entry));
</script>

<template>
  <span
    class="scope-badge"
    :class="{ 'scope-badge--custom': !isGlobalEntry }"
    :title="
      isGlobalEntry ? 'Shared with every User and managed by Maintainers' : 'Only you see this'
    "
    >{{ isGlobalEntry ? 'Global' : 'Custom' }}</span
  >
</template>
