import type { InjectionKey, Ref } from 'vue';
import type { Language } from '~/lib/users';

const authLanguage: InjectionKey<Ref<Language>> = Symbol('auth-language');

export function provideAuthLanguage() {
  const language = ref<Language>('en');
  provide(authLanguage, language);
  return language;
}

export function useAuthLanguage(resolve: () => Language) {
  const language = inject(authLanguage);
  if (!language) return;
  watchEffect(() => {
    language.value = resolve();
  });
  onBeforeUnmount(() => {
    language.value = 'en';
  });
}
