import { ConflictException, NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { providers, upstreamModels } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { deleteUnlessRouted } from '@/upstream/models/routed-models';
import { assertMayChange } from '@/upstream/models/workspace-scope';
import { DeleteProviderCommand } from '@/upstream/commands/impl/delete-provider.command';

@CommandHandler(DeleteProviderCommand)
export class DeleteProviderHandler implements ICommandHandler<DeleteProviderCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({ providerId, workspace }: DeleteProviderCommand): Promise<void> {
    const [provider] = await this.db
      .select({
        name: providers.name,
        userId: providers.userId,
        isFromCatalog: providers.isFromCatalog,
      })
      .from(providers)
      .where(eq(providers.id, providerId));
    if (!provider) {
      throw new NotFoundException('Provider not found');
    }
    assertMayChange(provider.userId, workspace, 'Provider');
    if (provider.isFromCatalog) {
      throw new ConflictException(
        `${provider.name} comes from the Catalog and can't be deleted. Disable it instead.`,
      );
    }
    await deleteUnlessRouted(
      this.db,
      `The Provider ${provider.name}`,
      eq(upstreamModels.providerId, providerId),
      async () => {
        await this.db.delete(providers).where(eq(providers.id, providerId));
      },
    );
    await this.snapshot.changed();
  }
}
