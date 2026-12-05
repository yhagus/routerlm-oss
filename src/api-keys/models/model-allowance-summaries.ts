import { NotFoundException } from '@nestjs/common';
import { asc, eq, inArray, type SQL } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { apiKeyAllowances } from '@/db/schemas';
import { findModelNames } from '@/libs/models/allowed-models';
import type { ModelAllowanceSummary } from './api-key';

const allowanceColumns = {
  id: apiKeyAllowances.id,
  apiKeyId: apiKeyAllowances.apiKeyId,
  label: apiKeyAllowances.label,
  modelIds: apiKeyAllowances.modelIds,
  spendLimit: apiKeyAllowances.spendLimit,
  spent: apiKeyAllowances.spent,
  requestRate: apiKeyAllowances.requestRate,
  concurrencyLimit: apiKeyAllowances.concurrencyLimit,
};

type AllowanceRow = Omit<ModelAllowanceSummary, 'models'> & { modelIds: string[] };

function summaryOf(row: AllowanceRow, modelNames: Map<string, string>): ModelAllowanceSummary {
  const { modelIds, ...rest } = row;
  return {
    ...rest,
    models: modelIds.map((id) => ({ id, name: modelNames.get(id) ?? null })),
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
  const modelNames = await findModelNames(
    db,
    rows.flatMap((row) => row.modelIds),
  );
  const byKey = new Map<string, ModelAllowanceSummary[]>();
  for (const { apiKeyId, ...row } of rows) {
    const summaries = byKey.get(apiKeyId) ?? [];
    summaries.push(summaryOf(row, modelNames));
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
  const modelNames = await findModelNames(
    db,
    rows.flatMap((row) => row.modelIds),
  );
  return rows.map(({ apiKeyId: _apiKeyId, ...row }) => summaryOf(row, modelNames));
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
