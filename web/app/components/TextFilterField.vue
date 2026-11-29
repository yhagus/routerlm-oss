<script setup lang="ts">
defineProps<{ label: string; placeholder: string }>();
const text = defineModel<string>({ required: true });

const draft = ref(text.value);
watch(text, (next) => {
  draft.value = next;
});

function commitDraft(): void {
  text.value = draft.value.trim();
}
</script>

<template>
  <label class="data-table-filter">
    <span class="data-table-filter__label">{{ label }}</span>
    <input
      v-model="draft"
      class="text-input"
      type="text"
      maxlength="200"
      :placeholder="placeholder"
      autocomplete="off"
      spellcheck="false"
      @change="commitDraft"
    />
  </label>
</template>
