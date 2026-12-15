<script setup lang="ts">
defineProps<{ users: ReturnType<typeof useUserFilter>; editing?: string }>();
</script>

<template>
  <label v-if="users.showOwner" class="field">
    <span class="field__label">User</span>
    <select
      v-if="!editing && users.combined"
      class="select-control"
      required
      :value="users.owner"
      @change="users.owner = ($event.target as HTMLSelectElement).value"
    >
      <option value="" disabled>Choose a User</option>
      <option v-for="option in users.owners" :key="option.value" :value="option.value">
        {{ option.label }}
      </option>
    </select>
    <span v-else>{{ users.label(editing || users.owner) }}</span>
  </label>
</template>
