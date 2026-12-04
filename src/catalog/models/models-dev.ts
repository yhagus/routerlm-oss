export interface ModelsDevModel {
  id: string;
  name: string;
  releaseDate: string | null;
}

export interface ModelsDevSnapshot {
  checkedAt: Date;
  modelsByProviderId: Map<string, ModelsDevModel[]>;
}
