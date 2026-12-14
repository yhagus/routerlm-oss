import { OnboardingGuard } from '@/auth/providers/onboarding.guard';
import { Authenticate } from '@nestjs/authentication';
import { applyDecorators, Controller, UseGuards } from '@nestjs/common';
import { SessionAuth } from '@/auth/providers/session-auth';
import { OnlyMaintainerNamesWorkspaceGuard } from '@/auth/providers/only-maintainer-names-workspace.guard';

export const DASHBOARD_API_PREFIX = 'api';

export function DashboardController(path: string): ClassDecorator {
  return applyDecorators(
    Controller(`${DASHBOARD_API_PREFIX}/${path}`),
    Authenticate({ providers: [SessionAuth] }),
    UseGuards(OnlyMaintainerNamesWorkspaceGuard, OnboardingGuard),
  );
}
