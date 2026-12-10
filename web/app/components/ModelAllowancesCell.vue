<script setup lang="ts">
import {
  hasDeletedModel,
  type ModelAllowanceSummary,
  modelAllowanceName,
  modelAllowancePriorityLabel,
  modelAllowanceTargetsLabel,
  requestRateLabel,
  spendLimitLabel,
} from '~/lib/api-keys';
import { concurrencyLimitLabel } from '~/lib/concurrencyLimit';

defineProps<{ allowances: ModelAllowanceSummary[] }>();
</script>

<template>
  <ul v-if="allowances.length > 0" class="allowance-summary">
    <li v-for="allowance in allowances" :key="allowance.id" class="allowance-summary__item">
      <span class="allowance-summary__name">
        {{ modelAllowanceName(allowance) }}
        <span
          v-if="hasDeletedModel(allowance)"
          class="status-badge"
          title="A Model of this Model Allowance was deleted, so the restriction still applies"
          >Deleted Model</span
        >
      </span>
      <span class="allowance-summary__models" :title="modelAllowanceTargetsLabel(allowance)">{{
        modelAllowanceTargetsLabel(allowance)
      }}</span>
      <span class="allowance-summary__limits tabular"
        >{{ spendLimitLabel(allowance) }} · {{ requestRateLabel(allowance) }} ·
        {{ concurrencyLimitLabel(allowance.concurrencyLimit)
        }}<template v-if="allowance.priority !== null">
          · {{ modelAllowancePriorityLabel(allowance.priority) }}</template
        ></span
      >
    </li>
  </ul>
  <span v-else class="value-never">—</span>
</template>
