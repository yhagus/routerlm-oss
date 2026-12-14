import { compareVersions } from 'compare-versions';
import { parseNote, type ReleaseNote } from '~/lib/releaseNotes';
import type { Language } from '~/lib/users';

const files = import.meta.glob('../../content/updates/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const notes = Object.values(files)
  .map((raw) => parseNote(String(raw)))
  .sort((a, b) => compareVersions(b.version, a.version));
const labels = {
  en: {
    name: "What's New",
    unread: 'Unread update',
    all: 'View all updates',
    close: 'Got it',
    latest: 'Latest',
    search: 'Search updates',
    versions: 'All versions',
    empty: 'No updates match these filters.',
    missing:
      'This release is unavailable on this installation. Browse the available updates below.',
    failed: 'Could not save your read status. Reopen the update to try again.',
  },
  id: {
    name: 'Yang Baru',
    unread: 'Pembaruan belum dibaca',
    all: 'Lihat semua pembaruan',
    close: 'Mengerti',
    latest: 'Terbaru',
    search: 'Cari pembaruan',
    versions: 'Semua versi',
    empty: 'Tidak ada pembaruan yang cocok dengan filter ini.',
    missing: 'Rilis ini tidak tersedia pada instalasi ini. Lihat pembaruan yang tersedia di bawah.',
    failed: 'Status baca gagal disimpan. Buka kembali pembaruan ini untuk mencoba lagi.',
  },
};

export function useUpdatesLanguage() {
  const profile = useUserProfile();
  const user = useCurrentUser();
  const override = useState<{ userId: string; language: Language; preferred: Language } | null>(
    'updates-language',
    () => null,
  );
  const language = computed<Language>({
    get() {
      const preferred = profile.value?.language ?? 'en';
      const choice = override.value;
      return choice && choice.userId === user.value?.id && choice.preferred === preferred
        ? choice.language
        : preferred;
    },
    set(value) {
      if (user.value && profile.value)
        override.value = {
          userId: user.value.id,
          language: value,
          preferred: profile.value.language,
        };
    },
  });
  const t = computed(() => labels[language.value]);
  return { language, t };
}

export function useReleaseNotes() {
  const { language, t } = useUpdatesLanguage();
  const profile = useUserProfile();
  const user = useCurrentUser();
  const { appVersion } = useRuntimeConfig().public;
  const { $dashboardApi } = useNuxtApp();
  const { showToast } = useToast();
  const available = notes.filter((note) => compareVersions(note.version, appVersion) <= 0);
  const latest = available.find((note) => note.version === appVersion);
  const unread = computed(() =>
    Boolean(
      profile.value &&
      latest &&
      (!profile.value.lastSeenVersion ||
        compareVersions(profile.value.lastSeenVersion, appVersion) < 0),
    ),
  );
  const saving = useState('updates-saving', () => false);
  async function markSeen() {
    if (!unread.value || saving.value) return;
    saving.value = true;
    const id = user.value?.id;
    try {
      const result = await $dashboardApi<{ lastSeenVersion: string }>(
        '/profile/last-seen-version',
        { method: 'PUT', body: { version: appVersion } },
      );
      if (profile.value && user.value?.id === id)
        profile.value.lastSeenVersion = result.lastSeenVersion;
    } catch {
      showToast(t.value.failed);
    } finally {
      saving.value = false;
    }
  }
  function localize(note: ReleaseNote) {
    return {
      ...(note[language.value] ?? note.en),
      version: note.version,
      date: note.date,
      displayDate: new Date(note.date).toLocaleDateString(
        language.value === 'id' ? 'id-ID' : 'en-GB',
        { dateStyle: 'long', timeZone: 'UTC' },
      ),
    };
  }
  return {
    t,
    language,
    unread,
    markSeen,
    latest: computed(() => latest && localize(latest)),
    releases: computed(() => available.map(localize)),
  };
}
