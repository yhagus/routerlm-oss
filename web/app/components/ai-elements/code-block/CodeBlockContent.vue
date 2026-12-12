<script setup lang="ts">
import type { BundledLanguage, ThemedToken } from 'shiki';
import type { TokenizedCode } from './utils';
import { cn } from '@/lib/utils';
import { computed, ref, shallowRef, watch } from 'vue';
import CodeBlockRegionCopy from './CodeBlockRegionCopy.vue';
import { findJsonBlocks, innermostBlockByLine, type JsonBlock, jsonBlockText } from './jsonBlocks';
import { createRawTokens, highlightCode, isBold, isItalic, isUnderline } from './utils';

const props = withDefaults(
  defineProps<{
    code: string;
    language: BundledLanguage;
    showLineNumbers?: boolean;
    copyableBlocks?: boolean;
  }>(),
  {
    showLineNumbers: false,
    copyableBlocks: false,
  },
);

const rawTokens = computed(() => createRawTokens(props.code));
// Try to get cached result synchronously, otherwise use raw tokens
const tokenized = ref<TokenizedCode>(highlightCode(props.code, props.language) ?? rawTokens.value);

watch(
  () => [props.code, props.language],
  () => {
    // Reset to raw tokens or cached result
    tokenized.value = highlightCode(props.code, props.language) ?? rawTokens.value;
    // Trigger async highlight
    highlightCode(props.code, props.language, (result) => {
      tokenized.value = result;
    });
  },
  { immediate: true },
);

const preStyle = computed(() => ({
  backgroundColor: tokenized.value.bg,
  color: tokenized.value.fg,
}));

interface KeyedToken {
  token: ThemedToken;
  key: string;
}
interface KeyedLine {
  tokens: KeyedToken[];
  key: string;
  index: number;
}

const keyedLines = computed<KeyedLine[]>(() =>
  tokenized.value.tokens.map((line, lineIdx) => ({
    key: `line-${lineIdx}`,
    index: lineIdx,
    tokens: line.map((token, tokenIdx) => ({
      token,
      key: `line-${lineIdx}-${tokenIdx}`,
    })),
  })),
);

const blocks = computed<JsonBlock[]>(() =>
  props.copyableBlocks && props.language === 'json' ? findJsonBlocks(props.code) : [],
);
const blockByLine = computed(() =>
  innermostBlockByLine(blocks.value, props.code.split('\n').length),
);
const blockByStart = computed(() => new Map(blocks.value.map((block) => [block.start, block])));
const activeBlock = shallowRef<JsonBlock | null>(null);

function activate(lineIndex: number): void {
  activeBlock.value = blockByLine.value[lineIndex] ?? null;
}

function lineClasses(lineIndex: number): string {
  const active = activeBlock.value;
  const isActive = active !== null && lineIndex >= active.start && lineIndex <= active.end;
  return cn(
    props.showLineNumbers ? lineNumberClasses : 'block',
    blocks.value.length > 0 && 'code-block__line',
    blockByStart.value.has(lineIndex) && 'flex items-center justify-between',
    isActive && 'code-block__line--active',
  );
}

const lineNumberClasses = cn(
  'block',
  'before:content-[counter(line)]',
  'before:inline-block',
  'before:[counter-increment:line]',
  'before:w-8',
  'before:mr-4',
  'before:text-right',
  'before:text-muted-foreground/50',
  'before:font-mono',
  'before:select-none',
);
</script>

<template>
  <div class="relative overflow-auto" @pointerleave="activeBlock = null">
    <pre
      :class="cn('dark:bg-(--shiki-dark-bg)! dark:text-(--shiki-dark)! m-0 p-4 text-sm')"
      :style="preStyle"
    ><code
        :class="cn(
          'font-mono text-sm',
          blocks.length > 0 && 'code-block__code',
          showLineNumbers && '[counter-increment:line_0] [counter-reset:line]',
        )"
      ><template v-for="line in keyedLines" :key="line.key"><!-- Line rendering component --><span
          :class="lineClasses(line.index)"
          @pointerenter="activate(line.index)"
        ><span class="code-block__text"><template v-if="line.tokens.length === 0">{{ '\n' }}</template><template v-else><!-- Token rendering component --><span
                v-for="tokenObj in line.tokens"
                :key="tokenObj.key"
                class="dark:bg-(--shiki-dark-bg)! dark:text-(--shiki-dark)!"
                :style="{
                  color: tokenObj.token.color,
                  backgroundColor: tokenObj.token.bgColor,
                  ...tokenObj.token.htmlStyle,
                  fontStyle: isItalic(tokenObj.token.fontStyle) ? 'italic' : undefined,
                  fontWeight: isBold(tokenObj.token.fontStyle) ? 'bold' : undefined,
                  textDecoration: isUnderline(tokenObj.token.fontStyle) ? 'underline' : undefined,
                }"
    >{{ tokenObj.token.content }}</span></template></span><CodeBlockRegionCopy
          v-if="blockByStart.has(line.index)"
          :text="jsonBlockText(code, blockByStart.get(line.index)!)"
          :label="blockByStart.get(line.index)!.label"
          @focus="activate(line.index)"
          @blur="activeBlock = null"
        /></span></template></code></pre>
  </div>
</template>
