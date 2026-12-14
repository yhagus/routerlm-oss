<script setup lang="ts">
import { companyBody } from '~/lib/companyBody';
import { apiErrorMessage } from '~/lib/api';
import { userRoleLabels, type UserProfile, type Language } from '~/lib/users';

const props = defineProps<{ profile: UserProfile }>();
const currentUser = useCurrentUser();
const savedProfile = useUserProfile();
const { $dashboardApi } = useNuxtApp();
const { showToast } = useToast();
const brandName = ref(props.profile.brandName);
const brandLogo = ref(props.profile.brandLogo);
const language = ref(props.profile.language);
const languages: { value: Language; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'id', label: 'Bahasa Indonesia' },
];
const saving = ref(false);
const error = ref('');

async function save() {
  saving.value = true;
  error.value = '';
  try {
    const first = !props.profile.brandSlug;
    const updated = await $dashboardApi<UserProfile>('/profile', {
      method: 'PUT',
      body: companyBody({
        brandName: brandName.value,
        brandLogo: brandLogo.value,
        language: language.value,
      }),
    });
    savedProfile.value = updated;
    brandName.value = updated.brandName;
    if (first) await navigateTo('/');
    else showToast('Profile saved');
  } catch (cause) {
    error.value = apiErrorMessage(cause, "Couldn't save your profile.");
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="form form--full-width-selects" @submit.prevent="save">
    <section class="setup-panel account-panel">
      <h2 class="field__label">Account</h2>
      <label class="field"
        ><span class="field__label">Email</span
        ><input :value="currentUser?.email" readonly class="text-input"
      /></label>
      <label class="field"
        ><span class="field__label">Role</span
        ><input
          :value="currentUser ? userRoleLabels[currentUser.role] : ''"
          readonly
          class="text-input"
      /></label>
      <div class="field">
        <span class="field__label">Preferred language</span>
        <AppSelect v-model="language" label="Preferred language" :options="languages" />
        <small class="user-hint">Used for emails, onboarding and release notes.</small>
      </div>
    </section>
    <section class="setup-panel account-panel">
      <h2 class="field__label">Company</h2>
      <CompanyFields v-model:brand-name="brandName" v-model:brand-logo="brandLogo" />
      <div v-if="profile?.brandSlug" class="field">
        <span class="field__label">Brand slug</span>
        <div class="slug">
          {{ profile.brandSlug }} <CopyIconButton :text="profile.brandSlug" label="brand slug" />
        </div>
      </div>
      <p v-else class="dialog__description">
        Confirm your brand name to create a permanent slug. You can change the name later.
      </p>
      <p v-if="error" class="form__error" role="alert">{{ error }}</p>
      <div class="dialog__actions">
        <button type="submit" class="button button--primary" :disabled="saving">
          {{ profile?.brandSlug ? 'Save changes' : 'Confirm company' }}
        </button>
      </div>
    </section>
  </form>
</template>

<style scoped>
.slug {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-wrap: anywhere;
}
</style>
