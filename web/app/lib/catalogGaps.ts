export interface NewestUpstreamModel {
  providerSlug: string;
  providerName: string;
  upstreamModelId: string;
  name: string;
  releaseDate: string | null;
  held: boolean;
}

export interface CatalogGapPage {
  checkedAt: string | null;
  items: NewestUpstreamModel[];
  total: number;
  page: number;
  pageSize: number;
}

export const CATALOG_GAPS_PATH = '/catalog/gaps';

export type CatalogGapStatus = 'all' | 'held' | 'not-held';

export const CATALOG_GAP_STATUS_OPTIONS: Array<{ value: CatalogGapStatus; label: string }> = [
  { value: 'all', label: 'All models' },
  { value: 'held', label: 'In your Catalog' },
  { value: 'not-held', label: 'Not in your Catalog' },
];

export function isCatalogGapStatus(value: string): value is CatalogGapStatus {
  return CATALOG_GAP_STATUS_OPTIONS.some((option) => option.value === value);
}

export function catalogGapsOf(models: NewestUpstreamModel[]): NewestUpstreamModel[] {
  return models.filter((model) => !model.held);
}
