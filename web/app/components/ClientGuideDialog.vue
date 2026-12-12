<script setup lang="ts">
import { ArrowUpRight, TriangleAlert } from '@lucide/vue';
import { computed } from 'vue';
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockCopyButton,
  CodeBlockHeader,
} from '@/components/ai-elements/code-block';
import {
  CLIENT_GUIDE_API_KEY_ENV,
  type ClientGuideTarget,
  clientGuideKeyLine,
  clientGuideLimitNote,
  clientGuideWarnings,
  opencodeClientGuide,
} from '~/lib/clientGuides';
import type { ProviderAccount } from '~/lib/upstream';

const props = defineProps<{
  targets: ClientGuideTarget[];
  providerAccounts?: ProviderAccount[] | null;
}>();
const isOpen = defineModel<boolean>('open', { required: true });

const { withGatewayUrl } = useGatewayUrl();

const config = computed(() => withGatewayUrl(opencodeClientGuide(props.targets)));
const keyLine = clientGuideKeyLine();
const warnings = computed(() =>
  clientGuideWarnings(props.targets, props.providerAccounts ?? undefined),
);
const limitNote = computed(() => clientGuideLimitNote(props.targets));
</script>

<template>
  <AppDialog v-model:open="isOpen" title="Connect a client" description="" hide-description wide>
    <div class="client-guide">
      <p v-if="warnings.length" class="client-guide__warning" role="note">
        <TriangleAlert :size="13" aria-hidden="true" />
        <span>{{ warnings.join(' ') }} Requests fail until that changes.</span>
      </p>

      <CodeBlock
        class="tw-scope rounded-xl border-[var(--line-soft)] [&_code]:text-xs [&_pre]:text-xs [&_pre]:leading-relaxed"
        :code="keyLine"
        language="bash"
      >
        <CodeBlockHeader
          class="border-b border-[var(--line-soft)] bg-[var(--panel-2)] py-1.5 pr-1.5 pl-2"
        >
          <span class="client-guide__label">{{ CLIENT_GUIDE_API_KEY_ENV }}</span>
          <CodeBlockActions>
            <CodeBlockCopyButton aria-label="Copy the key line" />
          </CodeBlockActions>
        </CodeBlockHeader>
      </CodeBlock>

      <CodeBlock
        class="tw-scope rounded-xl border-[var(--line-soft)] [&_code]:text-xs [&_pre]:max-h-[40dvh] [&_pre]:text-xs [&_pre]:leading-relaxed"
        :code="config"
        language="json"
        copyable-blocks
      >
        <CodeBlockHeader
          class="border-b border-[var(--line-soft)] bg-[var(--panel-2)] py-1.5 pr-1.5 pl-2"
        >
          <span class="client-guide__label">opencode.json</span>
          <CodeBlockActions>
            <CodeBlockCopyButton aria-label="Copy opencode.json" />
          </CodeBlockActions>
        </CodeBlockHeader>
      </CodeBlock>

      <p class="form__hint">
        Save it as <code>opencode.json</code> in your project, or at
        <code>~/.config/opencode/opencode.json</code> for every project.
      </p>

      <p v-if="limitNote" class="form__hint" role="note">{{ limitNote }}</p>

      <NuxtLink class="client-guide__docs" to="/docs/opencode" @click="isOpen = false">
        Full guide <ArrowUpRight :size="12" aria-hidden="true" />
      </NuxtLink>
    </div>

    <div class="dialog__actions">
      <button class="button" type="button" @click="isOpen = false">Close</button>
    </div>
  </AppDialog>
</template>
