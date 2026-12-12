import { BadRequestException, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { type ModelKind, upstreamModels } from '@/db/schemas';
import { upstreamModelVisibleTo } from '@/upstream/models/workspace-scope';

export async function assertRouteKindFits(
  db: Database,
  model: { name: string; kind: ModelKind; userId: string },
  upstreamModelRowId: string,
): Promise<void> {
  const [upstreamModel] = await db
    .select({ upstreamModelId: upstreamModels.upstreamModelId, kind: upstreamModels.kind })
    .from(upstreamModels)
    .where(and(eq(upstreamModels.id, upstreamModelRowId), upstreamModelVisibleTo(model.userId)));
  if (!upstreamModel) {
    throw new NotFoundException('Upstream Model not found');
  }
  if (upstreamModel.kind !== model.kind) {
    throw new BadRequestException(
      `The Upstream Model "${upstreamModel.upstreamModelId}" has the Kind ${upstreamModel.kind}, ` +
        `but the Model "${model.name}" has the Kind ${model.kind}`,
    );
  }
}
