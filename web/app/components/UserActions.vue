<script setup lang="ts">
import { Eye, UserCog } from '@lucide/vue';
import type { RowAction } from '~/components/RowActionsMenu.vue';
import { workspaceRootPath } from '~/lib/workspaceScope';
import { USER_ACTIONS, type UserAction, type UserActionKind } from '~/lib/userActions';
import { emailSetupHint, type DirectoryUser } from '~/lib/users';

const props = defineProps<{ user: DirectoryUser; emailEnabled: boolean; workspace?: boolean }>();
type MenuAction = UserActionKind | 'details';
const actions = computed<RowAction<MenuAction>[]>(() => {
  const items = USER_ACTIONS.map((action) =>
    action.id === 'reset-password' && !props.emailEnabled
      ? { ...action, isDisabled: true, hint: props.workspace ? emailSetupHint : undefined }
      : action,
  );
  return props.workspace ? items : [{ id: 'details', label: 'View details', icon: Eye }, ...items];
});
const emit = defineEmits<{ done: [action: UserAction] }>();
const menu = useTemplateRef<HTMLElement>('menu');
const action = ref<UserAction | null>(null);

function select(kind: MenuAction) {
  if (kind === 'details') return navigateTo(workspaceRootPath(props.user.id));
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
      :actions="actions"
      @select="select"
    >
      <template v-if="workspace" #trigger>
        <UserCog :size="16" aria-hidden="true" /><span>Manage user</span>
      </template>
    </RowActionsMenu>
    <UserActionDialog v-if="action" :action="action" @close="close" @done="done" />
  </div>
</template>
