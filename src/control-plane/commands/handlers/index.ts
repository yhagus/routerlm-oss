import { CreateCustomerApiKeyHandler } from './create-customer-api-key.handler';
import { CreateCustomerModelAllowanceHandler } from './create-customer-model-allowance.handler';
import { DeleteCustomerModelAllowanceHandler } from './delete-customer-model-allowance.handler';
import { RevokeCustomerApiKeyHandler } from './revoke-customer-api-key.handler';
import { RotateCustomerApiKeyHandler } from './rotate-customer-api-key.handler';
import { UpdateCustomerApiKeyHandler } from './update-customer-api-key.handler';
import { UpdateCustomerModelAllowanceHandler } from './update-customer-model-allowance.handler';

export const CommandHandlers = [
  CreateCustomerApiKeyHandler,
  UpdateCustomerApiKeyHandler,
  RotateCustomerApiKeyHandler,
  RevokeCustomerApiKeyHandler,
  CreateCustomerModelAllowanceHandler,
  UpdateCustomerModelAllowanceHandler,
  DeleteCustomerModelAllowanceHandler,
];
