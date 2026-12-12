import type { INestApplicationContext } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { models, routes } from '@/db/schemas';
import { truncateTables } from './truncate';
import { workspaceOwnerId } from './workspace-owner';

export async function deleteAllUpstreamData(
  app: INestApplicationContext,
  ...otherApps: INestApplicationContext[]
): Promise<void> {
  await truncateTables(
    app,
    sql.raw('users, models, model_groups, routes, providers, usage_logs'),
    ...otherApps,
  );
}

export async function deleteAllProviders(app: INestApplicationContext): Promise<void> {
  await truncateTables(app, sql.raw('providers'));
}

export async function deleteAllModels(app: INestApplicationContext): Promise<void> {
  await truncateTables(app, sql.raw('models, model_groups'));
}

export async function insertRouteTo(
  app: INestApplicationContext,
  db: Database,
  upstreamModelId: string,
  modelName: string,
  ownerId?: string,
): Promise<void> {
  const userId = ownerId ?? (await workspaceOwnerId(app));
  const [model] = await db
    .insert(models)
    .values({ userId, name: modelName })
    .returning({ id: models.id });
  await db.insert(routes).values({ userId, modelId: model.id, upstreamModelId });
}
