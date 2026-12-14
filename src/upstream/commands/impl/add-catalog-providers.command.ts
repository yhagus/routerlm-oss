import { Command } from '@nestjs/cqrs';

export class AddCatalogProvidersCommand extends Command<{ createdProviders: number }> {
  constructor(readonly slugs: string[]) {
    super();
  }
}
