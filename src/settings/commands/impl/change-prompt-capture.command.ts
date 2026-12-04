import { Command } from '@nestjs/cqrs';
import type { PromptCaptureSetting } from '@/settings/models/prompt-capture';

export class ChangePromptCaptureCommand extends Command<PromptCaptureSetting> {
  constructor(readonly capture: boolean) {
    super();
  }
}
