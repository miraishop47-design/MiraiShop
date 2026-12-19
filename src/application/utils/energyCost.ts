import { BillSettings, EnergySettings, PrintMaterial, PrinterSettings } from '../../domain/entities/EnergySettings';

/**
 * Costo de la energía de la impresora con la tarifa real del recibo (CENS,
 * estrato 1). Funciones puras: sin React ni Firebase, para poder probarlas.
 * No se redondea nada aquí; solo al mostrar.
 */

/** Tarifa con los porcentajes ya en decimales (57.7203 % → 0.577203). */
export interface Tariff {
  costoUnitario: number;
  porcentajeSubsidio: number;
  consumoSubsistencia: number;
  alumbradoPublico: number;
  cobroAdicionalActivo: boolean;
  metaConsumo: number;
  /** 1.1 = 110 % de la meta. */
  umbralCobro: number;
  recargo: number;
}

export const DEFAULT_PRINTER: PrinterSettings = {
  nombre: 'Bambu Lab A1 Combo',
  // Promedio imprimiendo; no la potencia máxima (350 W a 110 V), que es un pico de calentamiento.
  wattsPorMaterial: { PLA: 95, PETG: 95, ABS: 200, PC: 150 },
  // Bambu Lab no publica el dato de PETG para la A1: 95 W es provisional.
  estimados: ['PETG'],
  usaAms: true,
  wattsAms: 3.7,
  esperaImpresora: 5,
  esperaAms: 1,
};

export const DEFAULT_BILL: BillSettings = {
  costoUnitario: 1062.6847,
  porcentajeSubsidio: 57.7203,
  consumoSubsistencia: 130,
  alumbradoPublico: 8,
  cobroAdicionalActivo: true,
  metaConsumo: 130,
  umbralCobro: 110,
  recargo: 30,
  consumoMensualCasa: 172,
  kWhImpresoraMes: 24,
};

export const DEFAULT_ENERGY_SETTINGS: EnergySettings = { impresora: DEFAULT_PRINTER, recibo: DEFAULT_BILL };

export function tariffFromBill(bill: BillSettings): Tariff {
  return {
    costoUnitario: bill.costoUnitario,
    porcentajeSubsidio: bill.porcentajeSubsidio / 100,
    consumoSubsistencia: bill.consumoSubsistencia,
    alumbradoPublico: bill.alumbradoPublico / 100,
    cobroAdicionalActivo: bill.cobroAdicionalActivo,
    metaConsumo: bill.metaConsumo,
    umbralCobro: bill.umbralCobro / 100,
    recargo: bill.recargo / 100,
  };
}

/** kWh desde los que se cobra el recargo (143 con meta 130 y umbral 110 %). */
export const umbralKWh = (t: Tariff) => t.metaConsumo * t.umbralCobro;

/** Valor del recibo (COP) para un consumo de k kWh en el mes. */
export function factura(k: number, t: Tariff): number {
  const consumo = k * t.costoUnitario;
  const subsidio = Math.min(k, t.consumoSubsistencia) * t.costoUnitario * t.porcentajeSubsidio;
  // El alumbrado se cobra sobre el consumo valorado SIN subsidio.
  const alumbrado = k * t.costoUnitario * t.alumbradoPublico;
  const adicional = t.cobroAdicionalActivo ? Math.max(0, k - umbralKWh(t)) * t.costoUnitario * t.recargo : 0;
  return consumo - subsidio + alumbrado + adicional;
}

export interface Tramo {
  /** kWh donde empieza (excluido) y termina (incluido); hasta = null es "en adelante". */
  desde: number;
  hasta: number | null;
  /** COP que cuesta cada kWh adicional en este tramo. */
  precio: number;
  etiqueta: string;
}

const fmtKWh = (value: number) => value.toLocaleString('es-CO', { maximumFractionDigits: 2 });

/** Precio de un kWh más cuando el consumo del mes va en k (el kWh que termina en k). */
function precioMarginal(k: number, t: Tariff): number {
  const subsidiado = k <= t.consumoSubsistencia;
  const conRecargo = t.cobroAdicionalActivo && k > umbralKWh(t);
  return t.costoUnitario * (1 - (subsidiado ? t.porcentajeSubsidio : 0) + t.alumbradoPublico + (conRecargo ? t.recargo : 0));
}

/** Los tramos de precio del recibo, en orden: hasta 130, de 130 a 143, más de 143. */
export function tramos(t: Tariff): Tramo[] {
  const cortes = [t.consumoSubsistencia, ...(t.cobroAdicionalActivo ? [umbralKWh(t)] : [])]
    .filter((c) => c > 0)
    .sort((a, b) => a - b)
    // Dos cortes iguales (p. ej. meta × umbral = subsistencia) son uno solo.
    .filter((c, i, all) => i === 0 || c - all[i - 1] > 1e-9);

  const limites = [0, ...cortes];
  return limites.map((desde, i) => {
    const hasta = i + 1 < limites.length ? limites[i + 1] : null;
    // Un punto dentro del tramo para saber su precio.
    const muestra = hasta === null ? desde + 1 : (desde + hasta) / 2;
    const etiqueta =
      hasta === null
        ? `Más de ${fmtKWh(desde)} kWh`
        : desde === 0
          ? `Hasta ${fmtKWh(hasta)} kWh`
          : `De ${fmtKWh(desde)} a ${fmtKWh(hasta)} kWh`;
    return { desde, hasta, precio: precioMarginal(muestra, t), etiqueta };
  });
}

/** El tramo donde cae un consumo mensual de k kWh. */
export function tramoDe(k: number, t: Tariff): Tramo {
  const lista = tramos(t);
  return lista.find((tramo) => tramo.hasta === null || k <= tramo.hasta) ?? lista[lista.length - 1];
}

/** kWh de una impresión: (W impresora + W AMS) × horas / 1000. */
export function kWhImpresion(wattsImpresora: number, wattsAms: number, horas: number): number {
  return ((wattsImpresora + wattsAms) * horas) / 1000;
}

/** Vatios imprimiendo con ese material, AMS lite incluido si se usa. */
export function wattsImprimiendo(printer: PrinterSettings, material: PrintMaterial) {
  return { impresora: printer.wattsPorMaterial[material], ams: printer.usaAms ? printer.wattsAms : 0 };
}

export interface CostoEnergia {
  kWh: number;
  precioKWh: number;
  tramo: Tramo;
  costo: number;
}

/**
 * Costo de la energía de una pieza: sus kWh al precio del tramo donde está el
 * consumo mensual de la casa (con 172 kWh, 1466.50 COP/kWh).
 */
export function costoEnergiaPieza(kWh: number, consumoMensualCasa: number, t: Tariff): CostoEnergia {
  const tramo = tramoDe(consumoMensualCasa, t);
  return { kWh, precioKWh: tramo.precio, tramo, costo: kWh * tramo.precio };
}

export type CostoMensual =
  | { ok: true; kWh: number; costo: number; precioPromedio: number; sinImpresora: number; conImpresora: number }
  | { ok: false; error: string };

/**
 * Lo que la impresora sube el recibo en el mes: factura(casa) − factura(casa − impresora).
 * Se resta el recibo entero porque el consumo puede cruzar varios tramos.
 */
export function costoMensualImpresora(kWhImpresora: number, consumoMensualCasa: number, t: Tariff): CostoMensual {
  if (!(kWhImpresora >= 0)) return { ok: false, error: 'Los kWh de la impresora no pueden ser negativos.' };
  if (kWhImpresora > consumoMensualCasa) {
    return { ok: false, error: 'La impresora no puede gastar más kWh que toda la casa (el recibo incluye la impresora).' };
  }
  const conImpresora = factura(consumoMensualCasa, t);
  const sinImpresora = factura(consumoMensualCasa - kWhImpresora, t);
  const costo = conImpresora - sinImpresora;
  return { ok: true, kWh: kWhImpresora, costo, precioPromedio: kWhImpresora > 0 ? costo / kWhImpresora : 0, sinImpresora, conImpresora };
}
