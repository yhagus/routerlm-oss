import { Command } from '@nestjs/cqrs';

type PasswordAction =
  | { kind: 'forgot'; email: string }
  | { kind: 'request'; userId: string }
  | { kind: 'change'; userId: string; currentPassword: string; password: string; sessionId: string }
  | { kind: 'reset'; token: string; password: string }
  | { kind: 'operator'; email: string; password: string };

export class ResetPasswordCommand extends Command<void> {
  constructor(readonly action: PasswordAction) {
    super();
  }
}
