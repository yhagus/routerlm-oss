export interface NewestUpstreamModel {
  providerSlug: string;
  providerName: string;
  upstreamModelId: string;
  name: string;
  releaseDate: string | null;
  held: boolean;
}

export interface CatalogGapPage {
  checkedAt: Date | null;
  items: NewestUpstreamModel[];
  total: number;
  page: number;
  pageSize: number;
}
