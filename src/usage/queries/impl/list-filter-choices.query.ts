import { Query } from '@nestjs/cqrs';
import type { WorkspaceSelection } from '@/auth/models/workspace-selection';

interface Choice {
  id: string;
  userId: string;
  name: string;
}

export interface FilterChoices {
  models: (Choice & { displayName: string | null })[];
  keys: Choice[];
  allowances: { id: string; label: string | null; apiKeyId: string }[];
  integrations: Choice[];
  accounts: (Choice & { providerId: string })[];
  providers: (Omit<Choice, 'userId'> & {
    userId: string | null;
    logo: string | null;
    endpoints: { kind: string; baseUrl: string }[];
  })[];
}

export class ListFilterChoicesQuery extends Query<FilterChoices> {
  constructor(readonly scope: WorkspaceSelection) {
    super();
  }
}
