<script setup lang="ts">
import { Megaphone, ArrowRight, X } from '@lucide/vue';
const { latest, t, language, unread, markSeen } = useReleaseNotes();
const open = ref(false);
watch(open, (value) => {
  if (value) void markSeen();
});
</script>
<template>
  <template v-if="latest">
    <button
      class="updates-trigger"
      type="button"
      aria-haspopup="dialog"
      :title="t.name + ' v' + latest.version"
      @click="open = true"
    >
      <Megaphone :size="15" aria-hidden="true" />
      <span class="updates-label">{{ t.name }} <span>v{{ latest.version }}</span></span>
      <span v-if="unread" class="updates-dot"><span class="sr-only">{{ t.unread }}</span></span>
    </button>
    <AppDialog
      v-model:open="open"
      :title="t.name"
      :description="latest.title"
      hide-description
      wide
    >
      <div :lang="language">
        <div class="release-bar">
          <span
            >v{{ latest.version }} ·
            <time :datetime="latest.date">{{ latest.displayDate }}</time></span
          >
          <UpdateLanguage v-model="language" />
          <button
            class="icon-button"
            type="button"
            :aria-label="language === 'id' ? 'Tutup' : 'Close'"
            @click="open = false"
          >
            <X :size="16" />
          </button>
        </div>
        <div class="release-copy" tabindex="0">
          <h2>{{ latest.title }}</h2>
          <p>{{ latest.summary }}</p>
          <UpdateSections :sections="latest.sections" />
        </div>
        <div class="dialog__actions">
          <NuxtLink to="/updates" @click="open = false"
            >{{ t.all }} <ArrowRight :size="14"
          /></NuxtLink>
          <button type="button" class="button button--primary" @click="open = false">
            {{ t.close }}
          </button>
        </div>
      </div>
    </AppDialog>
  </template>
</template>
<style scoped>
.updates-trigger,
.release-bar,
.dialog__actions a {
  display: flex;
  align-items: center;
  gap: 7px;
}
.updates-trigger {
  position: relative;
  color: var(--ink-2);
  border: 0;
  background: transparent;
  padding: 7px 8px;
  border-radius: 8px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.updates-trigger:hover {
  background: var(--control-hover);
}
.updates-label span {
  color: var(--muted);
  font-weight: 500;
  margin-left: 3px;
}
.updates-dot {
  height: 6px;
  width: 6px;
  border-radius: 50%;
  background: var(--official);
}
.release-bar {
  color: var(--muted);
  font-size: 11px;
}
.release-bar > span {
  margin-right: auto;
}
.release-copy {
  max-height: 55dvh;
  overflow: auto;
  padding: 10px 8px 4px 0;
  overscroll-behavior: contain;
}
h2 {
  font-size: 20px;
  letter-spacing: -0.04em;
  margin: 0 0 6px;
  line-height: 1.3;
}
p {
  font-size: 13px;
  color: var(--muted);
  line-height: 1.55;
  margin: 0;
}
.dialog__actions {
  margin-top: 20px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
  justify-content: space-between;
}
.dialog__actions a {
  font-weight: 600;
  color: var(--ink);
  text-decoration: none;
  font-size: 12px;
}
.dialog__actions a:hover {
  text-decoration: underline;
}
@media (max-width: 1050px) {
  .updates-label {
    position: absolute;
    clip-path: inset(50%);
    width: 1px;
    height: 1px;
    overflow: hidden;
  }
  .updates-dot {
    position: absolute;
    right: 2px;
    top: 2px;
  }
  .updates-trigger {
    height: 32px;
    width: 32px;
    justify-content: center;
  }
}
</style>
