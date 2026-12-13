<script setup lang="ts">
import { UserCog } from '@lucide/vue';
import { USER_ACTIONS, type UserAction, type UserActionKind } from '~/lib/userActions';
import type { User } from '~/lib/users';

const props = defineProps<{ user: User; workspace?: boolean }>();
const emit = defineEmits<{ done: [action: UserAction] }>();
const menu = useTemplateRef<HTMLElement>('menu');
const action = ref<UserAction | null>(null);

function select(kind: UserActionKind): void {
  action.value = { kind, user: props.user };
}

async function close(): Promise<void> {
  action.value = null;
  await nextTick();
  menu.value?.querySelector('button')?.focus();
}

async function done(completed: UserAction): Promise<void> {
  await close();
  emit('done', completed);
}
</script>

<template>
  <div ref="menu" class="row-actions">
    <RowActionsMenu
      :label="workspace ? `Manage user ${user.email}` : `Actions for ${user.email}`"
      :actions="USER_ACTIONS"
      @select="select"
    >
      <template v-if="workspace" #trigger>
        <UserCog :size="16" aria-hidden="true" /><span>Manage user</span>
      </template>
    </RowActionsMenu>
    <UserActionDialog v-if="action" :action="action" @close="close" @done="done" />
  </div>
</template>
