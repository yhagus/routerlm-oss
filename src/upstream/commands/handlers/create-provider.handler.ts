import { ConflictException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { hasPostgresErrorCode, UNIQUE_VIOLATION } from '@/libs/models/postgres-errors';
import type { Database } from '@/db/schemas/relations';
import { providers } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import {
  assertQuirksFitEndpoints,
  assertServiceTierValuesFitEndpoints,
  type Provider,
} from '@/upstream/models/provider';
import { ownerOfNewEntry } from '@/upstream/models/workspace-scope';
import { CreateProviderCommand } from '@/upstream/commands/impl/create-provider.command';

@CommandHandler(CreateProviderCommand)
export class CreateProviderHandler implements ICommandHandler<CreateProviderCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({ newProvider, workspace }: CreateProviderCommand): Promise<Provider> {
    assertQuirksFitEndpoints(newProvider.endpoints, newProvider.quirks);
    assertServiceTierValuesFitEndpoints(newProvider.endpoints, newProvider.serviceTierValues);
    const userId = ownerOfNewEntry(workspace);
    if (userId === null) {
      await this.refuseCustomSlug(newProvider.slug);
    } else {
      await this.refuseGlobalSlug(newProvider.slug);
    }
    try {
      const [created] = await this.db
        .insert(providers)
        .values({ ...newProvider, userId })
        .returning();
      await this.snapshot.changed();
      return created;
    } catch (error) {
      if (hasPostgresErrorCode(error, UNIQUE_VIOLATION)) {
        throw new ConflictException(
          `A Provider with the slug "${newProvider.slug}" already exists`,
        );
      }
      throw error;
    }
  }

  private async refuseGlobalSlug(slug: string): Promise<void> {
    const [global] = await this.db
      .select({ id: providers.id })
      .from(providers)
      .where(and(eq(providers.slug, slug), isNull(providers.userId)));
    if (global) {
      throw new ConflictException(`A global Provider with the slug "${slug}" already exists`);
    }
  }

  private async refuseCustomSlug(slug: string): Promise<void> {
    const [custom] = await this.db
      .select({ id: providers.id })
      .from(providers)
      .where(and(eq(providers.slug, slug), isNotNull(providers.userId)))
      .limit(1);
    if (custom) {
      throw new ConflictException(`A custom Provider with the slug "${slug}" already exists`);
    }
  }
}
