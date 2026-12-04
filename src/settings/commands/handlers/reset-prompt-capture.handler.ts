import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ReloadSnapshotCommand } from '@/snapshot/commands/impl/reload-snapshot.command';
import { toPromptCaptureSetting } from '@/settings/models/prompt-capture-view';
import type { PromptCaptureSetting } from '@/settings/models/prompt-capture';
import { SETTING_DEFINITIONS } from '@/settings/models/setting-definitions';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ResetPromptCaptureCommand } from '@/settings/commands/impl/reset-prompt-capture.command';

@CommandHandler(ResetPromptCaptureCommand)
export class ResetPromptCaptureHandler implements ICommandHandler<ResetPromptCaptureCommand> {
  constructor(
    private readonly store: SettingsStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute(): Promise<PromptCaptureSetting> {
    await this.store.reset('captureRequestPrompts');
    await this.commandBus.execute(new ReloadSnapshotCommand());
    return toPromptCaptureSetting({
      value: SETTING_DEFINITIONS.captureRequestPrompts.default,
      isDefault: true,
    });
  }
}
