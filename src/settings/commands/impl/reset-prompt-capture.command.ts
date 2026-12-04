import { Command } from '@nestjs/cqrs';
import type { PromptCaptureSetting } from '@/settings/models/prompt-capture';

export class ResetPromptCaptureCommand extends Command<PromptCaptureSetting> {}
