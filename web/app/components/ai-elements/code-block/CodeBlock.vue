<script setup lang="ts">
import type { BundledLanguage } from 'shiki';
import type { HTMLAttributes } from 'vue';
import { computed, provide } from 'vue';
import CodeBlockContainer from './CodeBlockContainer.vue';
import CodeBlockContent from './CodeBlockContent.vue';
import { CodeBlockKey } from './context';

const props = withDefaults(
  defineProps<{
    code: string;
    language: BundledLanguage;
    showLineNumbers?: boolean;
    copyableBlocks?: boolean;
    class?: HTMLAttributes['class'];
  }>(),
  {
    showLineNumbers: false,
    copyableBlocks: false,
  },
);

provide(CodeBlockKey, {
  code: computed(() => props.code),
});
</script>

<template>
  <CodeBlockContainer :class="props.class" :language="props.language">
    <slot />
    <CodeBlockContent
      :code="props.code"
      :language="props.language"
      :show-line-numbers="props.showLineNumbers"
      :copyable-blocks="props.copyableBlocks"
    />
  </CodeBlockContainer>
</template>
