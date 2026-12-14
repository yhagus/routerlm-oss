import { Query } from '@nestjs/cqrs';

export interface CatalogChoice {
  slug: string;
  name: string;
  termsRisk: boolean;
  status: 'available' | 'added' | 'slug-taken';
}

export class ListCatalogProvidersQuery extends Query<CatalogChoice[]> {}
