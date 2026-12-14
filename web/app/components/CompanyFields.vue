<script setup lang="ts">
import type { Language } from '~/lib/users';

const props = defineProps<{ language?: Language }>();
const id = computed(() => props.language === 'id');
const brandName = defineModel<string>('brandName', { required: true });
const brandLogo = defineModel<string | null>('brandLogo', { required: true });
const fileInput = useTemplateRef<HTMLInputElement>('fileInput');
const error = ref('');
const maxBytes = 2 * 1024 * 1024;
const reading = ref(false);

function chooseFile() {
  const input = fileInput.value;
  const file = input?.files?.[0];
  if (!input || !file) return;
  input.value = '';
  error.value = '';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > maxBytes) {
    error.value = id.value
      ? 'Pilih PNG, JPEG atau WebP maksimal 2 MB.'
      : 'Choose a PNG, JPEG or WebP up to 2 MB.';
    return;
  }
  reading.value = true;
  const reader = new FileReader();
  reader.onloadend = () => {
    reading.value = false;
    if (typeof reader.result === 'string') brandLogo.value = reader.result;
    else error.value = id.value ? 'Gagal membaca gambar.' : "Couldn't read the image.";
  };
  reader.readAsDataURL(file);
}
</script>

<template>
  <label class="field">
    <span class="field__label">{{ id ? 'Nama brand' : 'Brand name' }}</span>
    <input
      class="text-input"
      v-model="brandName"
      maxlength="254"
      autocomplete="organization"
      required
      pattern=".*\S.*"
    />
  </label>
  <div class="field">
    <span class="field__label">{{ id ? 'Logo brand (opsional)' : 'Brand logo (optional)' }}</span>
    <div class="logo-controls">
      <BrandAvatar :brand="{ brandName, brandLogo }" />
      <input
        hidden
        ref="fileInput"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        @change="chooseFile"
      />
      <button type="button" class="button" :disabled="reading" @click="fileInput?.click()">
        <template v-if="brandLogo">{{ id ? 'Ganti logo' : 'Replace logo' }}</template>
        <template v-else>{{ id ? 'Unggah logo' : 'Upload logo' }}</template>
      </button>
      <button
        v-if="brandLogo"
        class="button"
        type="button"
        :disabled="reading"
        @click="
          brandLogo = null;
          error = '';
        "
      >
        {{ id ? 'Hapus' : 'Remove' }}
      </button>
    </div>
    <small class="user-hint">PNG, JPEG, WebP · {{ id ? 'Maksimal 2 MB' : 'Up to 2 MB' }}</small>
    <p v-if="error" role="alert" class="form__error">{{ error }}</p>
  </div>
</template>

<style scoped>
.logo-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  --avatar-size: 40px;
}
</style>
