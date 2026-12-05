import type { INestApplicationContext } from '@nestjs/common';
import { RedisConnection } from '@/redis/providers/redis-connection';
import {
  PUBLISHED_SNAPSHOT_FORMAT_VERSION,
  PUBLISHED_SNAPSHOT_KEY,
  type PublishedSnapshot,
} from '@/snapshot/models/published-snapshot';

const PUBLISH_LIMIT_MS = 2000;
const POLL_INTERVAL_MS = 50;

export async function readPublishedSnapshot(
  app: INestApplicationContext,
): Promise<PublishedSnapshot | null> {
  const stored = await app.get(RedisConnection).client.get(PUBLISHED_SNAPSHOT_KEY);
  if (stored === null) return null;
  const parsed: unknown = JSON.parse(stored);
  if (!isPublishedSnapshot(parsed)) {
    throw new Error(`The published snapshot has an unknown shape: ${stored.slice(0, 200)}`);
  }
  return parsed;
}

export async function deletePublishedSnapshot(app: INestApplicationContext): Promise<void> {
  await app.get(RedisConnection).client.del(PUBLISHED_SNAPSHOT_KEY);
}

export async function eventuallyPublished(
  app: INestApplicationContext,
  check: (published: PublishedSnapshot) => void,
): Promise<void> {
  const deadline = Date.now() + PUBLISH_LIMIT_MS;
  for (;;) {
    try {
      const published = await readPublishedSnapshot(app);
      if (published === null) throw new Error('No snapshot is published yet');
      check(published);
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  }
}

function isPublishedSnapshot(value: unknown): value is PublishedSnapshot {
  return (
    typeof value === 'object' &&
    value !== null &&
    'formatVersion' in value &&
    value.formatVersion === PUBLISHED_SNAPSHOT_FORMAT_VERSION &&
    'snapshot' in value &&
    typeof value.snapshot === 'object'
  );
}
