import { NotFoundException } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { sql } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { apiKeys } from '@/db/schemas';
import { ClearResponseCacheCommand } from '@/response-cache/commands/impl/clear-response-cache.command';
import { apiKeyOwnedBy } from '@/api-keys/models/find-unrevoked-api-key';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { RevokeApiKeyCommand } from '@/api-keys/commands/impl/revoke-api-key.command';

@CommandHandler(RevokeApiKeyCommand)
export class RevokeApiKeyHandler implements ICommandHandler<RevokeApiKeyCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
    private readonly commandBus: CommandBus,
  ) {}

  async execute({ id, userId }: RevokeApiKeyCommand): Promise<void> {
    const revoked = await this.db
      .update(apiKeys)
      .set({ revokedAt: sql`coalesce(${apiKeys.revokedAt}, now())`, encryptedKey: null })
      .where(apiKeyOwnedBy(id, userId))
      .returning({ id: apiKeys.id });
    if (revoked.length === 0) {
      throw new NotFoundException('API Key not found');
    }
    await this.snapshot.changed();
    await this.commandBus.execute(new ClearResponseCacheCommand(id));
  }
}
