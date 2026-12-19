/** Materiales con potencia propia en la impresora. */
export const PRINT_MATERIALS = ['PLA', 'PETG', 'ABS', 'PC'] as const;
export type PrintMaterial = (typeof PRINT_MATERIALS)[number];

/** Datos de la impresora, en vatios. */
export interface PrinterSettings {
  nombre: string;
  /** Potencia promedio imprimiendo (no el pico de calentamiento). */
  wattsPorMaterial: Record<PrintMaterial, number>;
  /** Materiales cuyo valor es provisional (el fabricante no lo publica). */
  estimados: PrintMaterial[];
  usaAms: boolean;
  wattsAms: number;
  esperaImpresora: number;
  esperaAms: number;
}

/**
 * Datos del recibo de luz, tal como se escriben en el formulario:
 * los porcentajes van en % (57.7203), no en decimales.
 */
export interface BillSettings {
  /** COP por kWh. */
  costoUnitario: number;
  porcentajeSubsidio: number;
  /** kWh al mes con subsidio. */
  consumoSubsistencia: number;
  /** % sobre el consumo valorado sin subsidio. */
  alumbradoPublico: number;
  /** Programa temporal (Resolución CREG 101 120 de 2026). */
  cobroAdicionalActivo: boolean;
  /** kWh. */
  metaConsumo: number;
  /** % de la meta desde el que se cobra el recargo. */
  umbralCobro: number;
  /** % de recargo sobre los kWh que pasen el umbral. */
  recargo: number;
  /** Total de kWh del recibo, impresora incluida. */
  consumoMensualCasa: number;
  /** kWh que gastó la impresora en el mes (para su costo mensual). */
  kWhImpresoraMes: number;
}

export interface EnergySettings {
  impresora: PrinterSettings;
  recibo: BillSettings;
  updatedAt?: string;
}
