import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Model } from './model';

export function requireChatModel(
  model: Pick<Model, 'kind'> | undefined,
): asserts model is Pick<Model, 'kind'> {
  if (!model) throw new NotFoundException('Model not found');
  if (model.kind !== 'chat')
    throw new BadRequestException('Persona is available only for chat Models');
}
