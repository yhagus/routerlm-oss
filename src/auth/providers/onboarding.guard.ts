import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { User } from '@/users/models/user';

const allowed = Symbol('duringOnboarding');
export const DuringOnboarding = () => SetMetadata(allowed, true);
export const incompleteProfile = Symbol('incompleteProfile');

@Injectable()
export class OnboardingGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext) {
    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: User & { [incompleteProfile]?: boolean } }>();
    if (
      user?.[incompleteProfile] &&
      !this.reflector.getAllAndOverride(allowed, [context.getHandler(), context.getClass()])
    )
      throw new ForbiddenException('Complete your profile before opening the dashboard');
    return true;
  }
}
