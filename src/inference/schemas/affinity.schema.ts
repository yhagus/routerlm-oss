import { z } from 'zod';

export const AFFINITY_STATES = ['home', 'moved'] as const;
export type AffinityState = (typeof AFFINITY_STATES)[number];

export const affinityOwnerSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('api-key'),
    apiKeyId: z.string(),
    customer: z.object({ integrationId: z.string(), customerId: z.string() }).nullable(),
  }),
  z.object({ kind: z.literal('playground'), userId: z.string() }),
]);
export type AffinityOwner = z.infer<typeof affinityOwnerSchema>;

export const promptCacheTotalsSchema = z.object({
  inputTokens: z.number(),
  cacheReadTokens: z.number(),
  isBroken: z.boolean(),
});
export type PromptCacheTotals = z.infer<typeof promptCacheTotalsSchema>;

export const storedAffinitySchema = z.object({
  owner: affinityOwnerSchema,
  upstreamModelId: z.string(),
  conversationId: z.string().nullable(),
  providerAccountId: z.string(),
  state: z.enum(AFFINITY_STATES),
  lastUsedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  promptCache: promptCacheTotalsSchema.nullable().default(null),
});
export type StoredAffinity = z.infer<typeof storedAffinitySchema>;
