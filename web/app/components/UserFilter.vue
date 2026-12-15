<script setup lang="ts">
defineProps<{ users: ReturnType<typeof useUserFilter> }>();
</script>

<template>
  <AppMultiSelect
    v-if="users.enabled"
    :model-value="users.selection"
    :options="users.options"
    label="Filter by User"
    noun="Users"
    match="all"
    placeholder="Select Users"
    searchable
    @update:model-value="users.selection = $event"
  />
</template>
