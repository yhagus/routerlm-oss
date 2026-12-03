<script setup lang="ts">
import { ChevronRight, RefreshCw } from '@lucide/vue';
import { checkedAgo } from '~/lib/quotaMeters';
import type { ProviderAccount } from '~/lib/upstream';

const props = defineProps<{
  account: ProviderAccount;
  now: number;
  isRefreshing: boolean;
  refresh: () => Promise<unknown>;
}>();
const isOpen = defineModel<boolean>('open', { required: true });

const scopedMeters = computed(() =>
  props.account.quotaMeters.filter((meter) => meter.scope !== null),
);
const isCreditPacks = computed(
  () =>
    scopedMeters.value.length > 0 && scopedMeters.value.every((meter) => meter.unit === 'credits'),
);
const liveMeters = computed(() =>
  scopedMeters.value
    .filter((meter) => !meter.scope?.startsWith('expired:'))
    .toSorted((first, second) => resetTimeOf(first.resetsAt) - resetTimeOf(second.resetsAt)),
);
const expiredMeters = computed(() =>
  scopedMeters.value
    .filter((meter) => meter.scope?.startsWith('expired:'))
    .toSorted((first, second) => resetTimeOf(second.resetsAt) - resetTimeOf(first.resetsAt)),
);

const title = computed(() => (isCreditPacks.value ? 'Credit packs' : 'Quota meters'));
const description = computed(() =>
  isCreditPacks.value
    ? `Every credit pack on ${props.account.name}.`
    : `Every meter on ${props.account.name} that applies to a single model.`,
);
const emptyNote = computed(() =>
  isCreditPacks.value ? 'No live credit packs reported.' : 'No live meters reported.',
);

const showExpired = ref(false);
watch(isOpen, (open) => {
  if (open) showExpired.value = false;
});

function resetTimeOf(resetsAt: string | null): number {
  return resetsAt === null ? Number.POSITIVE_INFINITY : new Date(resetsAt).getTime();
}
</script>

<template>
  <AppDialog v-model:open="isOpen" wide :title="title" :description="description">
    <div v-if="liveMeters.length" class="quota-packs">
      <QuotaMeterBar v-for="meter in liveMeters" :key="meter.key" :meter="meter" :now="now" />
    </div>
    <p v-else class="field__note">{{ emptyNote }}</p>

    <section v-if="expiredMeters.length" class="quota-packs__expired">
      <button
        class="quota-packs__expired-toggle"
        type="button"
        :aria-expanded="showExpired"
        @click="showExpired = !showExpired"
      >
        <ChevronRight
          class="quota-packs__chevron"
          :class="{ 'quota-packs__chevron--open': showExpired }"
          :size="12"
          aria-hidden="true"
        />
        Expired {{ isCreditPacks ? 'packs' : 'meters' }}
        <span class="cell-note tabular">{{ expiredMeters.length }}</span>
      </button>
      <ul v-if="showExpired" class="quota-packs__expired-list">
        <li v-for="meter in expiredMeters" :key="meter.key">
          <QuotaMeterBar :meter="meter" :now="now" is-expired />
        </li>
      </ul>
    </section>

    <div class="dialog__actions quota-packs__footer">
      <span class="cell-note tabular quota-packs__checked">{{
        checkedAgo(account.quotaCheckedAt, now)
      }}</span>
      <button class="button" type="button" :disabled="isRefreshing" @click="refresh()">
        <AppSpinner v-if="isRefreshing" label="" />
        <RefreshCw v-else :size="12" />
        Refresh
      </button>
      <button class="button button--primary" type="button" @click="isOpen = false">Done</button>
    </div>
  </AppDialog>
</template>
