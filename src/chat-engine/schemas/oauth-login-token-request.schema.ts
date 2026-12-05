import { z } from 'zod';

export const oauthLoginTokenRequestSchema = z.object({
  rejectedAccessToken: z.string().min(1).optional(),
});
export type OauthLoginTokenRequest = z.infer<typeof oauthLoginTokenRequestSchema>;
