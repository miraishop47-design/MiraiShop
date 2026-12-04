/** Fase del pedido: lo pidieron y aún no se entrega, o ya se entregó. */
export type ManualOrderStage = 'pedido' | 'entregado';

/**
 * Pedido que el cliente hace por fuera de la tienda (en persona, WhatsApp…)
 * y que el admin registra a mano. No descuenta inventario.
 */
export interface ManualOrder {
  id: string;
  /** Qué pidió. */
  objeto: string;
  /** Quién lo pidió. */
  persona: string;
  /** Precio acordado (COP). */
  precio: number;
  etapa: ManualOrderStage;
  pagado: boolean;
  createdAt?: string;
  /** Cuándo se marcó como entregado; null mientras está en la fase de pedido. */
  entregadoAt?: string | null;
}
