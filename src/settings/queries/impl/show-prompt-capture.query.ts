import { Query } from '@nestjs/cqrs';
import type { PromptCaptureSetting } from '@/settings/models/prompt-capture';

export class ShowPromptCaptureQuery extends Query<PromptCaptureSetting> {}
