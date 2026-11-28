import { type StoredAffinity, storedAffinitySchema } from '@/inference/schemas/affinity.schema';

export const AFFINITY_KEY_PREFIX = 'routerlm:affinity:';

export function affinityRedisKeyOf(bindingKey: string): string {
  return AFFINITY_KEY_PREFIX + bindingKey;
}

export function storedAffinityOf(value: string | null): StoredAffinity | null {
  if (value === null) {
    return null;
  }
  const parsed = storedAffinitySchema.safeParse(parsedJson(value));
  return parsed.success ? parsed.data : null;
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
