import { CurrentUser } from '@nestjs/authentication';

export function WorkspaceOwnerId(): ParameterDecorator {
  return CurrentUser('id');
}
