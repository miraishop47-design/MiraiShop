/**
 * Periodo que el admin quitó de las gráficas. Los pedidos no se borran:
 * solo dejan de contar en las estadísticas. [desde, hasta) en ISO.
 */
export interface HiddenStatsPeriod {
  id: string;
  desde: string;
  hasta: string;
  /** Cómo se muestra en la lista: "Semana del 8 al 14 dic 2026", "diciembre 2026"… */
  etiqueta: string;
  createdAt?: string;
}
