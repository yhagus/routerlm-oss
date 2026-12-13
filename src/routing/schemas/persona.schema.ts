import { z } from 'zod';
import { hasOnlyPersonaVariables } from '@/routing/models/persona';

export const personaInstructionsSchema = z
  .string()
  .max(16000)
  .refine((value) => value.trim().length > 0, 'Enter Persona instructions')
  .refine(
    hasOnlyPersonaVariables,
    'Use only {{model_name}}, {{group_name}} and {{group_slug}} in Persona instructions',
  );

export const personaDraftSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((name) => name.toLowerCase() !== 'default persona', 'Default persona is reserved'),
  instructions: personaInstructionsSchema,
});
export type PersonaDraft = z.infer<typeof personaDraftSchema>;

export const personaPatchSchema = personaDraftSchema
  .partial()
  .refine(
    (patch) => patch.name !== undefined || patch.instructions !== undefined,
    'Enter a Persona name or instructions',
  );
export type PersonaPatch = z.infer<typeof personaPatchSchema>;

export const personaPreviewSchema = z.strictObject({
  instructions: personaInstructionsSchema,
  groupId: z.uuid().toLowerCase().optional(),
});
export type PersonaPreviewInput = z.infer<typeof personaPreviewSchema>;
