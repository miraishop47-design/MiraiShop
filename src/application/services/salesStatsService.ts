import { FirebaseCollectionRepositoryImpl } from '../../infrastructure/firebase/FirebaseCollectionRepositoryImpl';
import { HiddenStatsPeriod } from '../../domain/entities/HiddenStatsPeriod';

const repository = new FirebaseCollectionRepositoryImpl<HiddenStatsPeriod>('graficasOcultas', (id, data) => ({
  id,
  desde: typeof data.desde === 'string' ? data.desde : '',
  hasta: typeof data.hasta === 'string' ? data.hasta : '',
  etiqueta: typeof data.etiqueta === 'string' ? data.etiqueta : '',
  createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
}));

/** Debe coincidir con firestore.rules. */
const MAX_LABEL = 60;

/** Periodos quitados de las gráficas: guardarlos, listarlos y restaurarlos. */
export const salesStatsService = {
  subscribeHidden(callback: (periods: HiddenStatsPeriod[]) => void, onError?: (error: Error) => void): () => void {
    return repository.subscribeToAll(
      (periods) => callback([...periods].sort((a, b) => b.desde.localeCompare(a.desde))),
      onError
    );
  },

  /**
   * Quita [desde, hasta) de las gráficas. Se corta en "ahora": las ventas
   * nuevas de la semana o el mes en curso sí siguen contando.
   */
  async hide(desde: Date, hasta: Date, etiqueta: string): Promise<void> {
    const until = new Date(Math.min(hasta.getTime(), Date.now()));
    if (!(desde < until)) throw new Error('El periodo no es válido.');
    await repository.create({
      desde: desde.toISOString(),
      hasta: until.toISOString(),
      etiqueta: etiqueta.slice(0, MAX_LABEL),
      createdAt: new Date().toISOString(),
    });
  },

  restore(id: string): Promise<void> {
    return repository.delete(id);
  },
};
