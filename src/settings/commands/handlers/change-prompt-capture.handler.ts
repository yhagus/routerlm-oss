import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ReloadSnapshotCommand } from '@/snapshot/commands/impl/reload-snapshot.command';
import { toPromptCaptureSetting } from '@/settings/models/prompt-capture-view';
import type { PromptCaptureSetting } from '@/settings/models/prompt-capture';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ChangePromptCaptureCommand } from '@/settings/commands/impl/change-prompt-capture.command';

@CommandHandler(ChangePromptCaptureCommand)
export class ChangePromptCaptureHandler implements ICommandHandler<ChangePromptCaptureCommand> {
  constructor(
    private readonly store: SettingsStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute({ capture }: ChangePromptCaptureCommand): Promise<PromptCaptureSetting> {
    await this.store.write('captureRequestPrompts', capture);
    await this.commandBus.execute(new ReloadSnapshotCommand());
    return toPromptCaptureSetting({ value: capture, isDefault: false });
  }
}
