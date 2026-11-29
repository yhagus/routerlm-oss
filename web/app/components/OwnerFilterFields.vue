<script setup lang="ts">
import type { FilterOption } from '~/lib/queryFilters';

defineProps<{ integrationOptions: FilterOption[] }>();
const integrationIds = defineModel<string[]>('integrationIds', { required: true });
const customerId = defineModel<string>('customerId', { required: true });
</script>

<template>
  <div class="data-table-filter">
    <span class="data-table-filter__label" aria-hidden="true">Integration</span>
    <AppMultiSelect
      v-model="integrationIds"
      :options="integrationOptions"
      label="Filter by Integration"
      placeholder="All Integrations"
      noun="Integrations"
    />
  </div>
  <TextFilterField v-model="customerId" label="Customer id" placeholder="Any Customer" />
</template>
