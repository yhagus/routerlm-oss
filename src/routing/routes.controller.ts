import {
  Body,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CommandBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import type { User } from '@/users/models/user';
import { AddRouteCommand } from './commands/impl/add-route.command';
import { RemoveRouteCommand } from './commands/impl/remove-route.command';
import { ReorderRoutesCommand } from './commands/impl/reorder-routes.command';
import { UpdateRouteCommand } from './commands/impl/update-route.command';
import type { ModelDetail } from './models/model';
import {
  type NewRoute,
  newRouteSchema,
  type RouteChanges,
  routeChangesSchema,
  type RouteOrder,
  routeOrderSchema,
} from './schemas/routing.schema';

@DashboardController('models/:modelId')
export class RoutesController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post('routes')
  addRoute(
    @CurrentUser() user: User,
    @Param('modelId', ParseUUIDPipe) modelId: string,
    @Body({ schema: newRouteSchema }) newRoute: NewRoute,
  ): Promise<ModelDetail> {
    return this.commandBus.execute(new AddRouteCommand(modelId, user.id, newRoute));
  }

  @Patch('routes/:routeId')
  updateRoute(
    @CurrentUser() user: User,
    @Param('modelId', ParseUUIDPipe) modelId: string,
    @Param('routeId', ParseUUIDPipe) routeId: string,
    @Body({ schema: routeChangesSchema }) changes: RouteChanges,
  ): Promise<ModelDetail> {
    return this.commandBus.execute(new UpdateRouteCommand(modelId, user.id, routeId, changes));
  }

  @Delete('routes/:routeId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeRoute(
    @CurrentUser() user: User,
    @Param('modelId', ParseUUIDPipe) modelId: string,
    @Param('routeId', ParseUUIDPipe) routeId: string,
  ): Promise<void> {
    return this.commandBus.execute(new RemoveRouteCommand(modelId, user.id, routeId));
  }

  @Put('route-order')
  reorderRoutes(
    @CurrentUser() user: User,
    @Param('modelId', ParseUUIDPipe) modelId: string,
    @Body({ schema: routeOrderSchema }) order: RouteOrder,
  ): Promise<ModelDetail> {
    return this.commandBus.execute(new ReorderRoutesCommand(modelId, user.id, order));
  }
}
