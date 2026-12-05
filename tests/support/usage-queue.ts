import type { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { USAGE_LOG_EVENT_KIND } from '@/chat-engine/models/chat-engine-events';
import { isRustChatEngine } from './chat-engine-mode';
import {
  appendRawChatEngineEvent,
  chatEngineEventsAfter,
  newestChatEngineEventId,
  untilChatEngineEventsSettle,
} from './chat-engine-events';

const DRAIN_TIMEOUT_MS = 5_000;
const POLL_INTERVAL_MS = 50;

let eventStreamClient: Redis | undefined;

export interface QueuedUsageLog {
  payload: unknown;
  deliverAgain(): Promise<void>;
}

export async function untilUsageQueueIsDrained(usageQueue: Queue): Promise<void> {
  await untilBullmqJobsAreDone(usageQueue);
  if (isRustChatEngine) {
    await untilChatEngineEventsSettle(streamClient());
  }
}

export async function usageLogsQueuedBy(
  usageQueue: Queue,
  sendRequests: () => Promise<unknown>,
): Promise<QueuedUsageLog[]> {
  return isRustChatEngine
    ? usageLogEventsAppendedBy(usageQueue, sendRequests)
    : usageJobsAddedBy(usageQueue, sendRequests);
}

async function usageJobsAddedBy(
  usageQueue: Queue,
  sendRequests: () => Promise<unknown>,
): Promise<QueuedUsageLog[]> {
  await usageQueue.pause();
  try {
    await sendRequests();
    const jobs = await usageQueue.getWaiting();
    return jobs.map((job) => ({
      payload: job.data,
      deliverAgain: async () => {
        await usageQueue.add(job.name, job.data);
      },
    }));
  } finally {
    await usageQueue.resume();
  }
}

async function usageLogEventsAppendedBy(
  usageQueue: Queue,
  sendRequests: () => Promise<unknown>,
): Promise<QueuedUsageLog[]> {
  const client = streamClient();
  const before = await newestChatEngineEventId(client);
  await sendRequests();
  await untilUsageQueueIsDrained(usageQueue);
  const appended = await chatEngineEventsAfter(client, before);
  return appended
    .filter((event) => event.envelope.kind === USAGE_LOG_EVENT_KIND)
    .map((event) => ({
      payload: event.envelope.payload,
      deliverAgain: () => appendRawChatEngineEvent(client, event.rawEvent),
    }));
}

async function untilBullmqJobsAreDone(usageQueue: Queue): Promise<void> {
  const deadline = Date.now() + DRAIN_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const counts = await usageQueue.getJobCounts('waiting', 'active', 'delayed');
    if (Object.values(counts).every((count) => count === 0)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error('The worker did not finish the usage jobs');
}

function streamClient(): Redis {
  eventStreamClient ??= new Redis(requireRedisUrl());
  return eventStreamClient;
}

function requireRedisUrl(): string {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error('REDIS_URL is not set; vitest.config.ts sets it for feature tests');
  return url;
}
