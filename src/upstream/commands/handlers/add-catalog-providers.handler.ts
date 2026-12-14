import { BadRequestException } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { SeedCatalogCommand } from '@/catalog/commands/impl/seed-catalog.command';
import { loadOptionalProviders } from '@/catalog/models/load-catalog';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { AddCatalogProvidersCommand } from '@/upstream/commands/impl/add-catalog-providers.command';

@CommandHandler(AddCatalogProvidersCommand)
export class AddCatalogProvidersHandler implements ICommandHandler<AddCatalogProvidersCommand> {
  constructor(
    private readonly commands: CommandBus,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({ slugs }: AddCatalogProvidersCommand): Promise<{ createdProviders: number }> {
    const catalog = await loadOptionalProviders();
    const selected = catalog.filter((entry) => slugs.includes(entry.slug));
    if (selected.length !== slugs.length) {
      throw new BadRequestException('Choose each optional Catalog Provider at most once.');
    }
    const { createdProviders } = await this.commands.execute(
      new SeedCatalogCommand(selected, 'add-selected'),
    );
    await this.snapshot.changed();
    return { createdProviders };
  }
}
