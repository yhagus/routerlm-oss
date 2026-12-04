import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { toPromptCaptureSetting } from '@/settings/models/prompt-capture-view';
import type { PromptCaptureSetting } from '@/settings/models/prompt-capture';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ShowPromptCaptureQuery } from '@/settings/queries/impl/show-prompt-capture.query';

@QueryHandler(ShowPromptCaptureQuery)
export class ShowPromptCaptureHandler implements IQueryHandler<ShowPromptCaptureQuery> {
  constructor(private readonly store: SettingsStore) {}

  async execute(): Promise<PromptCaptureSetting> {
    return toPromptCaptureSetting(await this.store.read('captureRequestPrompts'));
  }
}
