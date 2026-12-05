import { CreateApiKeyHandler } from './create-api-key.handler';
import { CreateModelAllowanceHandler } from './create-model-allowance.handler';
import { DeleteModelAllowanceHandler } from './delete-model-allowance.handler';
import { RevokeApiKeyHandler } from './revoke-api-key.handler';
import { RotateApiKeyHandler } from './rotate-api-key.handler';
import { UpdateApiKeyHandler } from './update-api-key.handler';
import { UpdateModelAllowanceHandler } from './update-model-allowance.handler';

export const CommandHandlers = [
  CreateApiKeyHandler,
  UpdateApiKeyHandler,
  RotateApiKeyHandler,
  RevokeApiKeyHandler,
  CreateModelAllowanceHandler,
  UpdateModelAllowanceHandler,
  DeleteModelAllowanceHandler,
];
