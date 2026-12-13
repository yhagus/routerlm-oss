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
  const [model] = await db
    .select()
    .from(models)
    .where(ownedBy(models, modelId, userId));
  if (!model) {
    throw new NotFoundException('Model not found');
  }
  return {
    ...model,
    personas:
      model.kind === 'chat'
        ? await db
            .select()
            .from(modelPersonas)
            .where(eq(modelPersonas.modelId, modelId))
            .orderBy(asc(modelPersonas.name))
        : [],
    groups: await findModelGroups(db, modelId),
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
