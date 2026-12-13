import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  foreignKey,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './access';
import { createdAt, id, updatedAt } from './columns';
import type { ReasoningEffort, ServiceTier } from '@/inference/models/internal-format';
import { MODEL_KINDS, upstreamModels } from './upstream';

export type ParameterValues = {
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  reasoningEffort?: ReasoningEffort;
  reasoningBudgetTokens?: number;
  stopSequences?: string[];
  serviceTier?: ServiceTier;
  voice?: string;
  watermark?: boolean;
};

export type ParameterCaps = Omit<
  ParameterValues,
  'stopSequences' | 'serviceTier' | 'voice' | 'watermark'
>;

export type ParameterPolicy = {
  defaults?: ParameterValues;
  forced?: ParameterValues;
  caps?: ParameterCaps;
  systemPrompt?: string;
};

function ownerId() {
  return uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });
}

export const models = pgTable(
  'models',
  {
    id: id(),
    userId: ownerId(),
    name: text('name').notNull(),
    displayName: text('display_name'),
    kind: text('kind', { enum: MODEL_KINDS }).notNull().default('chat'),
    isEnabled: boolean('is_enabled').notNull().default(true),
    selectedPersonaId: uuid('selected_persona_id'),
    personaEnabled: boolean('persona_enabled').notNull().default(true),
    parameterPolicy: jsonb('parameter_policy').$type<ParameterPolicy>().notNull().default({}),
    hasAutomaticCacheBreakpoints: boolean('has_automatic_cache_breakpoints')
      .notNull()
      .default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      name: 'models_selected_persona_fk',
      columns: [table.id, table.selectedPersonaId],
      foreignColumns: [modelPersonas.modelId, modelPersonas.id],
    }),
    unique('models_user_id_name_unique').on(table.userId, table.name),
  ],
);

export const modelPersonas = pgTable(
  'model_personas',
  {
    id: id(),
    modelId: uuid('model_id')
      .notNull()
      .references((): AnyPgColumn => models.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    instructions: text('instructions').notNull(),
  },
  (table) => [
    unique('model_personas_owner_id_unique').on(table.modelId, table.id),
    uniqueIndex('model_personas_model_name_unique').on(table.modelId, sql`lower(${table.name})`),
  ],
);

export const modelGroups = pgTable(
  'model_groups',
  {
    id: id(),
    userId: ownerId(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [unique('model_groups_user_id_slug_unique').on(table.userId, table.slug)],
);

export const modelGroupMembers = pgTable(
  'model_group_members',
  {
    modelId: uuid('model_id')
      .notNull()
      .references(() => models.id, { onDelete: 'cascade' }),
    modelGroupId: uuid('model_group_id')
      .notNull()
      .references(() => modelGroups.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.modelId, table.modelGroupId] }),
    index('model_group_members_model_group_id_idx').on(table.modelGroupId),
  ],
);

export const routes = pgTable(
  'routes',
  {
    id: id(),
    userId: ownerId(),
    modelId: uuid('model_id')
      .notNull()
      .references(() => models.id, { onDelete: 'cascade' }),
    upstreamModelId: uuid('upstream_model_id')
      .notNull()
      .references(() => upstreamModels.id),
    priority: integer('priority').notNull().default(0),
    isEnabled: boolean('is_enabled').notNull().default(true),
    parameterPolicyOverride: jsonb('parameter_policy_override').$type<ParameterPolicy>(),
    connectTimeoutMs: integer('connect_timeout_ms'),
    firstTokenTimeoutMs: integer('first_token_timeout_ms'),
    totalTimeoutMs: integer('total_timeout_ms'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('routes_model_id_priority_idx').on(table.modelId, table.priority)],
);
