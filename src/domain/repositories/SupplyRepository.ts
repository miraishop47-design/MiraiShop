/** Insumos de la calculadora (filamentos y accesorios) que guarda el superadmin. */
export interface SupplyRepository<T extends { id: string }> {
  subscribeToAll(callback: (items: T[]) => void, onError?: (error: Error) => void): () => void;
  create(data: Omit<T, 'id'>): Promise<void>;
  update(id: string, changes: Partial<Omit<T, 'id'>>): Promise<void>;
  delete(id: string): Promise<void>;
}
