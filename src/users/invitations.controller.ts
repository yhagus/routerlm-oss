import { CurrentUser } from '@nestjs/authentication';
import { Body, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { MaintainerOnly } from '@/auth/decorators/maintainer-only.decorator';
import type { User } from './models/user';
import { InvitationsService } from './providers/invitations.service';

@DashboardController('invitations')
@MaintainerOnly()
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}
  @Get()
  list() {
    return this.invitations.list();
  }
  @Post()
  @HttpCode(204)
  invite(
    @Body({ schema: z.object({ email: z.string().trim().max(254).pipe(z.email()) }) }) body: {
      email: string;
    },
    @CurrentUser() actor: User,
  ) {
    return this.invitations.invite(body.email, actor.id);
  }
  @Post(':id/resend')
  @HttpCode(204)
  resend(@Param('id', ParseUUIDPipe) id: string) {
    return this.invitations.manage(id, 'resend');
  }
  @Delete(':id')
  @HttpCode(204)
  revoke(@Param('id', ParseUUIDPipe) id: string) {
    return this.invitations.manage(id, 'revoke');
  }
}
