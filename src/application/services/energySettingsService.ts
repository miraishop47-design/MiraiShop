import { DocumentData } from 'firebase/firestore';
import { FirebaseSettingsRepositoryImpl } from '../../infrastructure/firebase/FirebaseSettingsRepositoryImpl';
import {
  BillSettings,
  EnergySettings,
  PRINT_MATERIALS,
  PrintMaterial,
  PrinterSettings,
} from '../../domain/entities/EnergySettings';
import { DEFAULT_BILL, DEFAULT_PRINTER } from '../utils/energyCost';

const num = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** Lo guardado, completando con los valores por defecto lo que falte o venga mal. */
function settingsFromDoc(data: DocumentData | undefined): EnergySettings {
  const p = (data?.impresora ?? {}) as Partial<PrinterSettings>;
  const r = (data?.recibo ?? {}) as Partial<BillSettings>;
  const watts = (p.wattsPorMaterial ?? {}) as Partial<Record<PrintMaterial, unknown>>;

  const impresora: PrinterSettings = {
    nombre: typeof p.nombre === 'string' && p.nombre.trim() ? p.nombre : DEFAULT_PRINTER.nombre,
    wattsPorMaterial: Object.fromEntries(
      PRINT_MATERIALS.map((m) => [m, num(watts[m], DEFAULT_PRINTER.wattsPorMaterial[m])])
    ) as Record<PrintMaterial, number>,
    estimados: Array.isArray(p.estimados)
      ? p.estimados.filter((m): m is PrintMaterial => PRINT_MATERIALS.includes(m as PrintMaterial))
      : DEFAULT_PRINTER.estimados,
    usaAms: typeof p.usaAms === 'boolean' ? p.usaAms : DEFAULT_PRINTER.usaAms,
    wattsAms: num(p.wattsAms, DEFAULT_PRINTER.wattsAms),
    esperaImpresora: num(p.esperaImpresora, DEFAULT_PRINTER.esperaImpresora),
    esperaAms: num(p.esperaAms, DEFAULT_PRINTER.esperaAms),
  };

  const recibo: BillSettings = {
    costoUnitario: num(r.costoUnitario, DEFAULT_BILL.costoUnitario),
    porcentajeSubsidio: num(r.porcentajeSubsidio, DEFAULT_BILL.porcentajeSubsidio),
    consumoSubsistencia: num(r.consumoSubsistencia, DEFAULT_BILL.consumoSubsistencia),
    alumbradoPublico: num(r.alumbradoPublico, DEFAULT_BILL.alumbradoPublico),
    cobroAdicionalActivo: typeof r.cobroAdicionalActivo === 'boolean' ? r.cobroAdicionalActivo : DEFAULT_BILL.cobroAdicionalActivo,
    metaConsumo: num(r.metaConsumo, DEFAULT_BILL.metaConsumo),
    umbralCobro: num(r.umbralCobro, DEFAULT_BILL.umbralCobro),
    recargo: num(r.recargo, DEFAULT_BILL.recargo),
    consumoMensualCasa: num(r.consumoMensualCasa, DEFAULT_BILL.consumoMensualCasa),
    kWhImpresoraMes: num(r.kWhImpresoraMes, DEFAULT_BILL.kWhImpresoraMes),
  };

  return { impresora, recibo, updatedAt: typeof data?.updatedAt === 'string' ? data.updatedAt : undefined };
}

const repository = new FirebaseSettingsRepositoryImpl<EnergySettings>('configuracionCalculadora', 'energia', settingsFromDoc);

/** Revisa lo escrito antes de guardar; devuelve el primer problema o null. */
export function validateEnergySettings({ impresora, recibo }: EnergySettings): string | null {
  const isNum = (v: number) => Number.isFinite(v);
  for (const m of PRINT_MATERIALS) {
    if (!isNum(impresora.wattsPorMaterial[m]) || impresora.wattsPorMaterial[m] <= 0) return `Escribe los vatios de ${m}.`;
  }
  if (![impresora.wattsAms, impresora.esperaImpresora, impresora.esperaAms].every((v) => isNum(v) && v >= 0)) {
    return 'Los vatios del AMS y en espera deben ser 0 o más.';
  }
  if (!isNum(recibo.costoUnitario) || recibo.costoUnitario <= 0) return 'Escribe el costo unitario del kWh.';
  const percents: [number, string][] = [
    [recibo.porcentajeSubsidio, 'El subsidio'],
    [recibo.alumbradoPublico, 'El alumbrado público'],
    [recibo.recargo, 'El recargo'],
  ];
  for (const [value, label] of percents) {
    if (!isNum(value) || value < 0 || value > 100) return `${label} debe estar entre 0 y 100 %.`;
  }
  if (!isNum(recibo.umbralCobro) || recibo.umbralCobro <= 0) return 'Escribe el umbral de cobro (%).';
  const kwh: [number, string][] = [
    [recibo.consumoSubsistencia, 'El consumo de subsistencia'],
    [recibo.metaConsumo, 'La meta de consumo'],
    [recibo.consumoMensualCasa, 'El consumo mensual de la casa'],
    [recibo.kWhImpresoraMes, 'El consumo mensual de la impresora'],
  ];
  for (const [value, label] of kwh) {
    if (!isNum(value) || value < 0) return `${label} debe ser 0 kWh o más.`;
  }
  if (recibo.kWhImpresoraMes > recibo.consumoMensualCasa) {
    return 'La impresora no puede gastar más kWh que toda la casa: el recibo ya incluye la impresora.';
  }
  return null;
}

/** Datos de la impresora y del recibo de luz de la calculadora (solo superadmin). */
export const energySettingsService = {
  subscribe(callback: (settings: EnergySettings) => void, onError?: (error: Error) => void): () => void {
    return repository.subscribe(callback, onError);
  },

  async save(settings: EnergySettings): Promise<void> {
    const problem = validateEnergySettings(settings);
    if (problem) throw new Error(problem);
    await repository.save({ impresora: settings.impresora, recibo: settings.recibo, updatedAt: new Date().toISOString() });
  },
};
