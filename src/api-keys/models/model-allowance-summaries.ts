import { NotFoundException } from '@nestjs/common';
import { asc, eq, inArray, type SQL } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { apiKeyAllowances } from '@/db/schemas';
import { findModelGroupNames, findModelNames } from '@/libs/models/allowed-models';
import type { ModelAllowanceSummary } from './api-key';

const allowanceColumns = {
  id: apiKeyAllowances.id,
  apiKeyId: apiKeyAllowances.apiKeyId,
  label: apiKeyAllowances.label,
  modelIds: apiKeyAllowances.modelIds,
  modelGroupIds: apiKeyAllowances.modelGroupIds,
  spendLimit: apiKeyAllowances.spendLimit,
  spent: apiKeyAllowances.spent,
  requestRate: apiKeyAllowances.requestRate,
  concurrencyLimit: apiKeyAllowances.concurrencyLimit,
  priority: apiKeyAllowances.priority,
};

type AllowanceRow = Omit<ModelAllowanceSummary, 'models' | 'modelGroups'> & {
  modelIds: string[];
  modelGroupIds: string[];
};

interface TargetNames {
  models: Map<string, string>;
  modelGroups: Map<string, string>;
}

async function findTargetNames(db: Database, rows: AllowanceRow[]): Promise<TargetNames> {
  return {
    models: await findModelNames(
      db,
      rows.flatMap((row) => row.modelIds),
    ),
    modelGroups: await findModelGroupNames(
      db,
      rows.flatMap((row) => row.modelGroupIds),
    ),
  };
}

function summaryOf(row: AllowanceRow, names: TargetNames): ModelAllowanceSummary {
  const { modelIds, modelGroupIds, ...rest } = row;
  return {
    ...rest,
    models: modelIds.map((id) => ({ id, name: names.models.get(id) ?? null })),
    modelGroups: modelGroupIds.map((id) => ({ id, name: names.modelGroups.get(id) ?? null })),
  };
}

export async function modelAllowancesByKey(
  db: Database,
  apiKeyIds: string[],
): Promise<Map<string, ModelAllowanceSummary[]>> {
  if (apiKeyIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select(allowanceColumns)
    .from(apiKeyAllowances)
    .where(inArray(apiKeyAllowances.apiKeyId, apiKeyIds))
    .orderBy(asc(apiKeyAllowances.createdAt), asc(apiKeyAllowances.id));
  const names = await findTargetNames(db, rows);
  const byKey = new Map<string, ModelAllowanceSummary[]>();
  for (const { apiKeyId, ...row } of rows) {
    const summaries = byKey.get(apiKeyId) ?? [];
    summaries.push(summaryOf(row, names));
    byKey.set(apiKeyId, summaries);
  }
  return byKey;
}

export async function selectModelAllowanceSummaries(
  db: Database,
  where?: SQL,
): Promise<ModelAllowanceSummary[]> {
  const rows = await db
    .select(allowanceColumns)
    .from(apiKeyAllowances)
    .where(where)
    .orderBy(asc(apiKeyAllowances.createdAt), asc(apiKeyAllowances.id));
  const names = await findTargetNames(db, rows);
  return rows.map(({ apiKeyId: _apiKeyId, ...row }) => summaryOf(row, names));
}

export async function selectModelAllowanceSummary(
  db: Database,
  id: string,
): Promise<ModelAllowanceSummary> {
  const [summary] = await selectModelAllowanceSummaries(db, eq(apiKeyAllowances.id, id));
  if (!summary) {
    throw new NotFoundException('Model Allowance not found');
  }
  return summary;
}
