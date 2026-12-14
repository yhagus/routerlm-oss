<script setup lang="ts">
useHead({ title: 'Profile' });
const profile = useUserProfile();
</script>

<template>
  <div class="page-view account-details" v-if="profile">
    <PageHeading title="Profile" />
    <ProfileDetails :profile="profile" />
    <ChangePasswordForm />
  </div>
</template>

<style scoped>
.account-details {
  max-width: 940px;
  display: grid;
  gap: 16px;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
}
@media (min-width: 1100px) {
  .account-details {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.account-details :deep(.page-heading) {
  grid-column: 1/-1;
  margin-bottom: 0;
}
</style>
