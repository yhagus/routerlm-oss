import { BrandLogoUpload } from '@/users/decorators/brand-logo.decorator';
import { DeliveryService } from '@/mail/providers/delivery.service';
import { InvitationsService } from '@/users/providers/invitations.service';
import { ResetPasswordCommand } from '@/users/commands/impl/reset-password.command';
import {
  acceptanceSchema,
  passwordResetSchema,
  type Acceptance,
  type PasswordReset,
} from '@/users/schemas/password-reset.schema';
import { DuringOnboarding } from './providers/onboarding.guard';
import { CurrentUser, Public, SignInService } from '@nestjs/authentication';
import {
  Body,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { z } from 'zod';
import { CreateFirstUserCommand } from '@/users/commands/impl/create-first-user.command';
import type { User } from '@/users/models/user';
import { FindUserByCredentialsQuery } from '@/users/queries/impl/find-user-by-credentials.query';
import { IsSetupRequiredQuery } from '@/users/queries/impl/is-setup-required.query';
import { type NewUser, newUserSchema } from '@/users/schemas/new-user.schema';
import { DashboardController } from './decorators/dashboard-controller.decorator';

const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_LENGTH = 1_024;
const loginSchema = z.object({
  email: z.string().max(MAX_EMAIL_LENGTH),
  password: z.string().max(MAX_PASSWORD_LENGTH),
});
type Login = z.infer<typeof loginSchema>;

const INVALID_CREDENTIALS = 'Invalid email or password';

@DashboardController('auth')
@DuringOnboarding()
export class AuthController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly invitations: InvitationsService,
    private readonly delivery: DeliveryService,
    private readonly signIn: SignInService,
  ) {}

  @Public()
  @Get('setup')
  async getSetupStatus(): Promise<{ isSetupRequired: boolean; emailEnabled: boolean }> {
    return {
      emailEnabled: await this.delivery.enabled(),
      isSetupRequired: await this.queryBus.execute(new IsSetupRequiredQuery()),
    };
  }

  @Public()
  @Post('setup')
  @BrandLogoUpload()
  async completeSetup(@Body({ schema: newUserSchema }) newUser: NewUser): Promise<User> {
    const user = await this.commandBus.execute(new CreateFirstUserCommand(newUser));
    await this.signIn.signIn(user.id, { method: 'password' });
    return user;
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body({ schema: loginSchema }) login: Login): Promise<User> {
    const user = await this.queryBus.execute(
      new FindUserByCredentialsQuery(login.email, login.password),
    );
    if (!user) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    await this.signIn.signIn(user.id, { method: 'password' });
    return user;
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(): Promise<void> {
    await this.signIn.signOut();
  }

  @Get('me')
  getCurrentUser(@CurrentUser() user: User): User {
    return user;
  }

  @Public()
  @Get('invitation')
  preview(@Query('token') token: string) {
    return this.invitations.preview(typeof token === 'string' ? token : '');
  }
  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('accept-invitation')
  @BrandLogoUpload()
  async accept(@Body({ schema: acceptanceSchema }) input: Acceptance) {
    const user = await this.invitations.accept(input);
    await this.signIn.signIn(user.id, { method: 'password' });
    return user;
  }
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 3600000 } })
  @Post('forgot-password')
  @HttpCode(204)
  forgot(
    @Body({ schema: z.object({ email: z.string().trim().max(254).pipe(z.email()) }) }) input: {
      email: string;
    },
  ) {
    return this.commandBus.execute(
      new ResetPasswordCommand({ kind: 'forgot', email: input.email }),
    );
  }
  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('reset-password')
  @HttpCode(204)
  reset(@Body({ schema: passwordResetSchema }) input: PasswordReset) {
    return this.commandBus.execute(new ResetPasswordCommand({ ...input, kind: 'reset' }));
  }
}
