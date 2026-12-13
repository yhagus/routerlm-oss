import { NotFoundException } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import {
  modelPersonas,
  models,
  providerAccounts,
  providers,
  routes,
  upstreamModels,
} from '@/db/schemas';
import type { ModelDetail, RouteSummary } from './model';
import { findModelGroups } from './model-group-memberships';
import { ownedBy } from '@/libs/models/workspace-ownership';

export async function findModelDetail(
  db: Database,
  modelId: string,
  userId: string,
): Promise<ModelDetail> {
  const rows = await db
    .select({ model: models, persona: modelPersonas })
    .from(models)
    .leftJoin(modelPersonas, and(eq(models.kind, 'chat'), eq(modelPersonas.modelId, models.id)))
    .where(ownedBy(models, modelId, userId))
    .orderBy(asc(modelPersonas.name));
  const model = rows[0]?.model;
  if (!model) {
    throw new NotFoundException('Model not found');
  }
  return {
    ...model,
    personas: rows.flatMap(({ persona }) => (persona ? [persona] : [])),
    groups: await findModelGroups(db, model.id),
    routes: await listRouteSummaries(db, modelId, userId),
  };
}

function listRouteSummaries(
  db: Database,
  modelId: string,
  userId: string,
): Promise<RouteSummary[]> {
  return db
    .select({
      id: routes.id,
      priority: routes.priority,
      isEnabled: routes.isEnabled,
      connectTimeoutMs: routes.connectTimeoutMs,
      firstTokenTimeoutMs: routes.firstTokenTimeoutMs,
      totalTimeoutMs: routes.totalTimeoutMs,
      parameterPolicyOverride: routes.parameterPolicyOverride,
      provider: {
        id: providers.id,
        slug: providers.slug,
        name: providers.name,
        isEnabled: providers.isEnabled,
      },
      upstreamModel: {
        id: upstreamModels.id,
        upstreamModelId: upstreamModels.upstreamModelId,
        capabilities: upstreamModels.capabilities,
        isEnabled: upstreamModels.isEnabled,
      },
      enabledProviderAccountCount: db.$count(
        providerAccounts,
        and(
          eq(providerAccounts.providerId, providers.id),
          eq(providerAccounts.userId, userId),
          eq(providerAccounts.isEnabled, true),
        ),
      ),
    })
    .from(routes)
    .innerJoin(upstreamModels, eq(routes.upstreamModelId, upstreamModels.id))
    .innerJoin(providers, eq(upstreamModels.providerId, providers.id))
    .where(eq(routes.modelId, modelId))
    .orderBy(asc(routes.priority), asc(routes.createdAt));
}
