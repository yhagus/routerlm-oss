import { DeletePersonaHandler } from './delete-persona.handler';
import { SavePersonaHandler } from './save-persona.handler';
import { AddRouteHandler } from './add-route.handler';
import { CreateModelHandler } from './create-model.handler';
import { DeleteModelHandler } from './delete-model.handler';
import { RemoveRouteHandler } from './remove-route.handler';
import { ReorderRoutesHandler } from './reorder-routes.handler';
import { UpdateModelHandler } from './update-model.handler';
import { UpdateRouteHandler } from './update-route.handler';

export const CommandHandlers = [
  CreateModelHandler,
  SavePersonaHandler,
  DeletePersonaHandler,
  UpdateModelHandler,
  DeleteModelHandler,
  AddRouteHandler,
  UpdateRouteHandler,
  RemoveRouteHandler,
  ReorderRoutesHandler,
];
