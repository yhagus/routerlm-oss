<script setup lang="ts">
definePageMeta({ layout: 'auth', wideAuthCard: true });
useHead({ title: 'Complete your profile' });
const profile = useUserProfile();
const currentUser = useCurrentUser();
const { $dashboardApi } = useNuxtApp();
async function signOut() {
  await $dashboardApi('/auth/logout', { method: 'POST' });
  currentUser.value = null;
  profile.value = null;
  await navigateTo('/login');
}
</script>

<template>
  <div v-if="profile" class="page-view">
    <div v-if="profile.mustChangePassword" class="auth-card__heading">
      <h1>Replace your temporary password</h1>
      <p>Choose a password for {{ currentUser?.email }} to open your workspace.</p>
    </div>
    <div v-else class="auth-card__heading">
      <h1>Complete your company profile</h1>
      <p>Check the suggested brand name before continuing to your workspace.</p>
    </div>
    <ChangePasswordForm v-if="profile.mustChangePassword" />
    <ProfileDetails v-else :profile="profile" />
    <button class="button" type="button" @click="signOut">Sign out</button>
  </div>
</template>
