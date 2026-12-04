import { FirebaseCollectionRepositoryImpl } from '../../infrastructure/firebase/FirebaseCollectionRepositoryImpl';
import { ManualOrder, ManualOrderStage } from '../../domain/entities/ManualOrder';

const repository = new FirebaseCollectionRepositoryImpl<ManualOrder>('pedidos', (id, data) => ({
  id,
  objeto: typeof data.objeto === 'string' ? data.objeto : '',
  persona: typeof data.persona === 'string' ? data.persona : '',
  precio: typeof data.precio === 'number' && Number.isFinite(data.precio) ? data.precio : 0,
  etapa: data.etapa === 'entregado' ? 'entregado' : 'pedido',
  pagado: data.pagado === true,
  createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
  entregadoAt: typeof data.entregadoAt === 'string' ? data.entregadoAt : null,
}));

/** Debe coincidir con firestore.rules. */
export const MAX_MANUAL_ORDER_TEXT = 100;

export type ManualOrderInput = Pick<ManualOrder, 'objeto' | 'persona' | 'precio' | 'pagado'>;

function cleanText(value: string, label: string): string {
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text) throw new Error(`Escribe ${label}.`);
  if (text.length > MAX_MANUAL_ORDER_TEXT) {
    throw new Error(`${label.charAt(0).toUpperCase() + label.slice(1)} no puede tener más de ${MAX_MANUAL_ORDER_TEXT} caracteres.`);
  }
  return text;
}

function validate(input: ManualOrderInput): ManualOrderInput {
  const objeto = cleanText(input.objeto, 'qué pidieron');
  const persona = cleanText(input.persona, 'quién lo pidió');
  if (!Number.isFinite(input.precio) || input.precio < 0) {
    throw new Error('Escribe el precio del pedido.');
  }
  return { objeto, persona, precio: input.precio, pagado: input.pagado };
}

/** Los más recientes primero. */
const newestFirst = (a: ManualOrder, b: ManualOrder) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '');

export const manualOrderService = {
  subscribe(callback: (orders: ManualOrder[]) => void, onError?: (error: Error) => void): () => void {
    return repository.subscribeToAll((orders) => callback([...orders].sort(newestFirst)), onError);
  },

  /** Todo pedido nuevo empieza en la fase "pedido". */
  async create(input: ManualOrderInput): Promise<void> {
    await repository.create({
      ...validate(input),
      etapa: 'pedido',
      createdAt: new Date().toISOString(),
      entregadoAt: null,
    });
  },

  async update(id: string, input: ManualOrderInput): Promise<void> {
    await repository.update(id, validate(input));
  },

  setStage(id: string, etapa: ManualOrderStage): Promise<void> {
    return repository.update(id, {
      etapa,
      entregadoAt: etapa === 'entregado' ? new Date().toISOString() : null,
    });
  },

  setPaid(id: string, pagado: boolean): Promise<void> {
    return repository.update(id, { pagado });
  },

  delete(id: string): Promise<void> {
    return repository.delete(id);
  },
};
