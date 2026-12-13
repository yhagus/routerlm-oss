import { Command } from '@nestjs/cqrs';
import type { BulkSelection } from '@/upstream/schemas/model-discovery.schema';
export interface ImportCounts {
  created: number;
  updated: number;
  unchanged: number;
}
export class UpsertModelsCommand extends Command<ImportCounts> {
  constructor(
    readonly ownerId: string,
    readonly input: BulkSelection,
  ) {
    super();
  }
}
