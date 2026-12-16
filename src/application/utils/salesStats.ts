import { Order } from '../../domain/entities/Order';
import { ManualOrder } from '../../domain/entities/ManualOrder';
import { HiddenStatsPeriod } from '../../domain/entities/HiddenStatsPeriod';

export type SaleSource = 'tienda' | 'manual';

export interface SaleItem {
  nombre: string;
  unidades: number;
  total: number;
}

/** Una venta, venga de la tienda o de un pedido registrado a mano. */
export interface Sale {
  id: string;
  source: SaleSource;
  date: Date;
  total: number;
  items: SaleItem[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const monthFormat = new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric' });
const shortMonthFormat = new Intl.DateTimeFormat('es-CO', { month: 'short' });
const dayMonthFormat = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short' });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toDate(value: any): Date | null {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Ventas que cuentan en las gráficas:
 * - Tienda: pedidos no cancelados, en la fecha en que se aceptaron.
 * - Manuales: solo los pagados (los no pagados aún no son dinero), en la fecha del pedido.
 */
export function buildSales(orders: Order[], manualOrders: ManualOrder[]): Sale[] {
  const sales: Sale[] = [];

  for (const order of orders) {
    const date = toDate(order.createdAt);
    if (!date || order.status === 'cancelado') continue;
    sales.push({
      id: `tienda-${order.id}`,
      source: 'tienda',
      date,
      total: order.total || 0,
      items: (order.items ?? []).map((item) => ({
        nombre: item.nombre,
        unidades: item.totalUnits ?? item.cantidad ?? 0,
        total: item.subtotal ?? item.precio * item.cantidad,
      })),
    });
  }

  for (const order of manualOrders) {
    const date = toDate(order.createdAt);
    if (!date || !order.pagado) continue;
    sales.push({
      id: `manual-${order.id}`,
      source: 'manual',
      date,
      total: order.precio,
      items: [{ nombre: order.objeto, unidades: 1, total: order.precio }],
    });
  }

  return sales.sort((a, b) => a.date.getTime() - b.date.getTime());
}

export function isHidden(sale: Sale, periods: HiddenStatsPeriod[]): boolean {
  const time = sale.date.getTime();
  return periods.some((p) => time >= new Date(p.desde).getTime() && time < new Date(p.hasta).getTime());
}

// ─── Fechas (hora local) ──────────────────────────────────────────────────────

export const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** La semana empieza el lunes. */
export function startOfWeek(date: Date): Date {
  const day = startOfDay(date);
  const fromMonday = (day.getDay() + 6) % 7;
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - fromMonday);
}

export const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);

export const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
export const addMonths = (date: Date, months: number) => new Date(date.getFullYear(), date.getMonth() + months, 1);

const shortMonth = (date: Date) => shortMonthFormat.format(date).replace('.', '');

/** "14 – 20 dic 2026" o "29 dic – 4 ene 2027". */
export function weekLabel(start: Date): string {
  const end = addDays(start, 6);
  const from = start.getMonth() === end.getMonth() ? String(start.getDate()) : `${start.getDate()} ${shortMonth(start)}`;
  return `${from} – ${end.getDate()} ${shortMonth(end)} ${end.getFullYear()}`;
}

export const monthLabel = (start: Date) => monthFormat.format(start);

// ─── Agrupaciones ─────────────────────────────────────────────────────────────

export type Grouping = 'dia' | 'semana' | 'mes';

export interface Bucket {
  key: string;
  /** Texto corto para el eje. */
  label: string;
  /** Texto completo para el detalle. */
  title: string;
  start: Date;
  total: number;
  ventas: number;
}

const bucketStart = (date: Date, grouping: Grouping) =>
  grouping === 'dia' ? startOfDay(date) : grouping === 'semana' ? startOfWeek(date) : startOfMonth(date);

const nextBucket = (date: Date, grouping: Grouping) =>
  grouping === 'dia' ? addDays(date, 1) : grouping === 'semana' ? addDays(date, 7) : addMonths(date, 1);

/** Dinero por día/semana/mes entre from y to, con los periodos sin ventas en cero. */
export function groupSales(sales: Sale[], grouping: Grouping, from: Date, to: Date): Bucket[] {
  const buckets: Bucket[] = [];
  const index = new Map<number, Bucket>();

  for (let start = bucketStart(from, grouping); start <= to; start = nextBucket(start, grouping)) {
    const bucket: Bucket = {
      key: start.toISOString(),
      label:
        grouping === 'mes'
          ? `${shortMonthFormat.format(start).replace('.', '')}${start.getMonth() === 0 ? ` ${String(start.getFullYear()).slice(2)}` : ''}`
          : dayMonthFormat.format(start).replace('.', ''),
      title: grouping === 'dia' ? dayMonthFormat.format(start) : grouping === 'semana' ? `Semana ${weekLabel(start)}` : monthLabel(start),
      start,
      total: 0,
      ventas: 0,
    };
    buckets.push(bucket);
    index.set(start.getTime(), bucket);
  }

  for (const sale of sales) {
    const bucket = index.get(bucketStart(sale.date, grouping).getTime());
    if (!bucket) continue;
    bucket.total += sale.total;
    bucket.ventas += 1;
  }
  return buckets;
}

/** Elige la agrupación para que la gráfica no tenga demasiadas barras. */
export function groupingFor(from: Date, to: Date): Grouping {
  const days = (to.getTime() - from.getTime()) / DAY_MS;
  if (days <= 31) return 'dia';
  if (days <= 120) return 'semana';
  return 'mes';
}

export interface ProductStat {
  nombre: string;
  unidades: number;
  total: number;
}

/** Sin tildes, mayúsculas ni espacios de más: "Llavero NFC" y "llavero  nfc" son el mismo. */
const productKey = (name: string) =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function topProducts(sales: Sale[]): ProductStat[] {
  const products = new Map<string, ProductStat & { spellings: Map<string, number> }>();
  for (const sale of sales) {
    for (const item of sale.items) {
      const name = item.nombre?.trim() || 'Sin nombre';
      const key = productKey(name);
      const current = products.get(key) ?? { nombre: name, unidades: 0, total: 0, spellings: new Map<string, number>() };
      current.unidades += item.unidades;
      current.total += item.total;
      current.spellings.set(name, (current.spellings.get(name) ?? 0) + item.unidades);
      products.set(key, current);
    }
  }
  // Se muestra como se escribió más veces ("Llavero NFC" antes que "llavero nfc").
  return [...products.values()].map(({ spellings, unidades, total }) => ({
    nombre: [...spellings.entries()].sort((a, b) => b[1] - a[1])[0][0],
    unidades,
    total,
  }));
}
