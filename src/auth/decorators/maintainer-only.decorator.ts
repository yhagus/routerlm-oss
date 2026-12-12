import { applyDecorators, UseGuards } from '@nestjs/common';
import { RequiredRole, RoleGuard } from '@/auth/providers/role.guard';

export function MaintainerOnly(): ClassDecorator & MethodDecorator {
  return applyDecorators(RequiredRole('maintainer'), UseGuards(RoleGuard));
}
