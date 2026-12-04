/** Colección simple de Firestore: suscribirse, crear, actualizar y eliminar. */
export interface CollectionRepository<T extends { id: string }> {
  subscribeToAll(callback: (items: T[]) => void, onError?: (error: Error) => void): () => void;
  create(data: Omit<T, 'id'>): Promise<void>;
  update(id: string, changes: Partial<Omit<T, 'id'>>): Promise<void>;
  delete(id: string): Promise<void>;
}
