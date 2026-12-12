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
import { WorkspaceOwnerId } from '@/auth/decorators/current-workspace.decorator';
import { CommandBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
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
    @WorkspaceOwnerId() ownerId: string,
    @Param('modelId', ParseUUIDPipe) modelId: string,
    @Body({ schema: newRouteSchema }) newRoute: NewRoute,
  ): Promise<ModelDetail> {
    return this.commandBus.execute(new AddRouteCommand(modelId, ownerId, newRoute));
  }

  @Patch('routes/:routeId')
  updateRoute(
    @WorkspaceOwnerId() ownerId: string,
    @Param('modelId', ParseUUIDPipe) modelId: string,
    @Param('routeId', ParseUUIDPipe) routeId: string,
    @Body({ schema: routeChangesSchema }) changes: RouteChanges,
  ): Promise<ModelDetail> {
    return this.commandBus.execute(new UpdateRouteCommand(modelId, ownerId, routeId, changes));
  }

  @Delete('routes/:routeId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeRoute(
    @WorkspaceOwnerId() ownerId: string,
    @Param('modelId', ParseUUIDPipe) modelId: string,
    @Param('routeId', ParseUUIDPipe) routeId: string,
  ): Promise<void> {
    return this.commandBus.execute(new RemoveRouteCommand(modelId, ownerId, routeId));
  }

  @Put('route-order')
  reorderRoutes(
    @WorkspaceOwnerId() ownerId: string,
    @Param('modelId', ParseUUIDPipe) modelId: string,
    @Body({ schema: routeOrderSchema }) order: RouteOrder,
  ): Promise<ModelDetail> {
    return this.commandBus.execute(new ReorderRoutesCommand(modelId, ownerId, order));
  }
}
