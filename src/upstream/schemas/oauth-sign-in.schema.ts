import { z } from 'zod';
import { OAUTH_REGIONS } from '@/db/schemas';

export const newOauthSignInSchema = z.strictObject({
  providerId: z.uuid(),
  region: z.enum(OAUTH_REGIONS).optional(),
  providerAccountId: z.uuid().optional(),
});
export type NewOauthSignIn = z.infer<typeof newOauthSignInSchema>;

export const finishOauthSignInSchema = z.strictObject({
  callbackUrl: z.string().trim().min(1).max(4096),
});
export type FinishOauthSignIn = z.infer<typeof finishOauthSignInSchema>;

export const storedOauthSignInSchema = z.object({
  userId: z.uuid(),
  providerId: z.uuid(),
  region: z.enum(OAUTH_REGIONS).nullable(),
  providerAccountId: z.uuid().optional(),
  deviceId: z.string().min(1),
  flow: z.enum(['device-code', 'callback']),
  verificationUri: z.string().min(1),
  verificationUriComplete: z.string().min(1).nullable(),
  userCode: z.string().min(1).optional(),
  encryptedDeviceCode: z.string().min(1).optional(),
  encryptedCallback: z.string().min(1).optional(),
  expiresAt: z.number(),
  pollIntervalSeconds: z.number().positive(),
  outcome: z.discriminatedUnion('status', [
    z.object({ status: z.literal('pending') }),
    z.object({ status: z.literal('completed'), providerAccountId: z.uuid() }),
    z.object({ status: z.literal('denied') }),
    z.object({ status: z.literal('expired') }),
  ]),
});
export type StoredOauthSignIn = z.infer<typeof storedOauthSignInSchema>;
