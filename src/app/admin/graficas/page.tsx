'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser } from '../../../application/utils/roles';
import { firestoreErrorMessage } from '../../../application/utils/firestoreErrors';
import { orderService } from '../../../application/services/orderService';
import { manualOrderService } from '../../../application/services/manualOrderService';
import { salesStatsService } from '../../../application/services/salesStatsService';
import { Order } from '../../../domain/entities/Order';
import { ManualOrder } from '../../../domain/entities/ManualOrder';
import { HiddenStatsPeriod } from '../../../domain/entities/HiddenStatsPeriod';
import {
  Bucket,
  ProductStat,
  SaleSource,
  addDays,
  addMonths,
  buildSales,
  groupSales,
  groupingFor,
  isHidden,
  monthLabel,
  startOfDay,
  startOfMonth,
  startOfWeek,
  topProducts,
  weekLabel,
} from '../../../application/utils/salesStats';
import { formatCOP } from '../../components/OrderHistoryList';

type RangeId = '7d' | '30d' | 'mes' | '12m' | 'todo' | 'custom';
type SourceFilter = 'todas' | SaleSource;
type ProductSort = 'unidades' | 'total';

const RANGES: { id: RangeId; label: string }[] = [
  { id: '7d', label: '7 días' },
  { id: '30d', label: '30 días' },
  { id: 'mes', label: 'Este mes' },
  { id: '12m', label: '12 meses' },
  { id: 'todo', label: 'Todo' },
  { id: 'custom', label: 'Elegir fechas' },
];

const SOURCES: { id: SourceFilter; label: string }[] = [
  { id: 'todas', label: 'Todas las ventas' },
  { id: 'tienda', label: 'Tienda' },
  { id: 'manual', label: 'Pedidos manuales' },
];

const TOP_LIMIT = 10;
const cardClass = 'bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-3xl shadow-sm';
const dayFormat = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' });

/** yyyy-mm-dd en hora local, para los <input type="date">. */
const toInputDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const fromInputDate = (value: string) => {
  const [y, m, d] = value.split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : null;
};

/** Pesos abreviados para el eje: $1,2 M, $350 mil. */
function shortCOP(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M`;
  if (value >= 1_000) return `$${Math.round(value / 1_000).toLocaleString('es-CO')} mil`;
  return `$${Math.round(value)}`;
}

function rangeDates(range: RangeId, now: Date, firstSale: Date | null, custom: { from: string; to: string }) {
  const today = startOfDay(now);
  switch (range) {
    case '7d':
      return { from: addDays(today, -6), to: now };
    case '30d':
      return { from: addDays(today, -29), to: now };
    case 'mes':
      return { from: startOfMonth(now), to: now };
    case '12m':
      return { from: addMonths(startOfMonth(now), -11), to: now };
    case 'todo':
      return { from: firstSale ? startOfDay(firstSale) : startOfMonth(now), to: now };
    case 'custom': {
      const from = fromInputDate(custom.from) ?? addDays(today, -29);
      const toDay = fromInputDate(custom.to) ?? today;
      // "Hasta" incluye todo ese día.
      const to = new Date(addDays(toDay, 1).getTime() - 1);
      return from <= to ? { from, to } : { from: startOfDay(to), to: new Date(addDays(from, 1).getTime() - 1) };
    }
  }
}

function MoneyChart({ buckets }: { buckets: Bucket[] }) {
  const max = Math.max(...buckets.map((b) => b.total), 0);
  // Que no se amontonen las fechas: ~12 etiquetas en pantalla grande, ~5 en el celular.
  const labelEvery = Math.max(1, Math.ceil(buckets.length / 12));
  const mobileLabelEvery = Math.max(1, Math.ceil(buckets.length / 5));

  if (max === 0) {
    return (
      <div className="h-64 flex items-center justify-center rounded-2xl border border-dashed border-gray-200 dark:border-gray-800 text-sm text-gray-400">
        No hay ventas en este periodo.
      </div>
    );
  }

  return (
    <div className="flex gap-3">
      <div className="flex flex-col justify-between h-64 pb-6 text-[11px] font-semibold text-gray-400 text-right shrink-0 w-14">
        <span>{shortCOP(max)}</span>
        <span>{shortCOP(max / 2)}</span>
        <span>$0</span>
      </div>
      <div className="flex-1 min-w-0">
        <div className="relative h-58 border-b border-l border-gray-200 dark:border-gray-800">
          <div aria-hidden="true" className="absolute inset-x-0 top-0 border-t border-dashed border-gray-100 dark:border-gray-800/70" />
          <div aria-hidden="true" className="absolute inset-x-0 top-1/2 border-t border-dashed border-gray-100 dark:border-gray-800/70" />
          <ul className="absolute inset-0 flex items-end gap-[3px] px-1" aria-label="Dinero generado por fecha">
            {buckets.map((bucket) => (
              <li
                key={bucket.key}
                className="group relative flex-1 h-full flex items-end min-w-0"
                aria-label={`${bucket.title}: ${formatCOP(bucket.total)}`}
              >
                <div
                  className={`w-full rounded-t-md transition-colors ${bucket.total > 0 ? 'bg-gradient-to-t from-emerald-600 to-teal-400 group-hover:from-emerald-500 group-hover:to-teal-300' : ''}`}
                  style={{ height: bucket.total > 0 ? `max(${(bucket.total / max) * 100}%, 3px)` : 0 }}
                />
                <div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-10 whitespace-nowrap rounded-xl bg-gray-900 dark:bg-gray-800 text-white px-3 py-2 text-xs shadow-xl">
                  <p className="font-bold">{bucket.title}</p>
                  <p>{formatCOP(bucket.total)} · {bucket.ventas} {bucket.ventas === 1 ? 'venta' : 'ventas'}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex gap-[3px] px-1 mt-1.5">
          {buckets.map((bucket, index) => (
            <span key={bucket.key} className="flex-1 min-w-0 text-center text-[10px] font-semibold text-gray-400 overflow-visible whitespace-nowrap">
              {index % mobileLabelEvery === 0 ? (
                bucket.label
              ) : index % labelEvery === 0 ? (
                <span className="hidden sm:inline">{bucket.label}</span>
              ) : null}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function ProductsChart({ products, sort }: { products: ProductStat[]; sort: ProductSort }) {
  if (products.length === 0) {
    return <p className="py-10 text-center text-sm text-gray-400">No hay productos vendidos en este periodo.</p>;
  }
  const max = Math.max(...products.map((p) => p[sort]), 1);
  return (
    <ol className="space-y-3">
      {products.map((product, index) => (
        <li key={product.nombre}>
          <div className="flex items-baseline justify-between gap-3 text-sm mb-1">
            <span className="font-bold text-gray-800 dark:text-gray-100 truncate">
              <span className="text-gray-400 mr-2">{index + 1}.</span>
              {product.nombre}
            </span>
            <span className="shrink-0 text-xs font-semibold text-gray-500 dark:text-gray-400">
              {product.unidades} {product.unidades === 1 ? 'unidad' : 'unidades'} · {formatCOP(product.total)}
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-purple-500"
              style={{ width: `${Math.max((product[sort] / max) * 100, 2)}%` }}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function AdminChartsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const isAdmin = !loading && isAdminUser(user);

  const [now] = useState(() => new Date());
  const [orders, setOrders] = useState<Order[]>([]);
  const [manualOrders, setManualOrders] = useState<ManualOrder[]>([]);
  const [hidden, setHidden] = useState<HiddenStatsPeriod[]>([]);
  const [loaded, setLoaded] = useState({ orders: false, manual: false, hidden: false });
  const [loadError, setLoadError] = useState<string | null>(null);

  const [range, setRange] = useState<RangeId>('30d');
  const [custom, setCustom] = useState(() => ({ from: toInputDate(addDays(now, -29)), to: toInputDate(now) }));
  const [source, setSource] = useState<SourceFilter>('todas');
  const [productSort, setProductSort] = useState<ProductSort>('unidades');

  const [weekToHide, setWeekToHide] = useState('');
  const [monthToHide, setMonthToHide] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!loading) {
      if (!user) {
        router.push('/auth/login');
      } else if (!isAdminUser(user)) {
        router.push('/');
      }
    }
  }, [user, loading, router]);

  useEffect(() => {
    if (!isAdmin) return;
    const onError = (fallback: string) => (err: Error) => {
      console.warn('[MiraiShop] Error en gráficas:', err.message);
      setLoadError(firestoreErrorMessage(err, fallback));
    };
    const unsubscribers = [
      orderService.subscribeOrders((items) => {
        setOrders(items);
        setLoaded((l) => ({ ...l, orders: true }));
      }),
      manualOrderService.subscribe((items) => {
        setManualOrders(items);
        setLoaded((l) => ({ ...l, manual: true }));
      }, onError('No se pudieron cargar los pedidos manuales.')),
      salesStatsService.subscribeHidden((items) => {
        setHidden(items);
        setLoaded((l) => ({ ...l, hidden: true }));
      }, onError('No se pudieron cargar los periodos quitados de las gráficas.')),
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50/50 dark:bg-gray-950/50">
        <div className="text-center space-y-4">
          <div className="inline-block w-12 h-12 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-gray-500 dark:text-gray-400 font-medium">Verificando credenciales...</p>
        </div>
      </div>
    );
  }

  const isLoading = !loaded.orders || !loaded.manual || !loaded.hidden;

  // Ventas que cuentan: sin los periodos quitados.
  const allSales = buildSales(orders, manualOrders);
  const visibleSales = allSales.filter((sale) => !isHidden(sale, hidden));
  const sourceSales = source === 'todas' ? visibleSales : visibleSales.filter((s) => s.source === source);

  const { from, to } = rangeDates(range, now, sourceSales[0]?.date ?? null, custom);
  const periodSales = sourceSales.filter((sale) => sale.date >= from && sale.date <= to);
  const grouping = range === '12m' ? 'mes' : groupingFor(from, to);
  const buckets = groupSales(periodSales, grouping, from, to);

  const totalMoney = periodSales.reduce((sum, s) => sum + s.total, 0);
  const totalUnits = periodSales.reduce((sum, s) => sum + s.items.reduce((u, i) => u + i.unidades, 0), 0);
  const moneyBySource = (src: SaleSource) => periodSales.filter((s) => s.source === src).reduce((sum, s) => sum + s.total, 0);
  const products = topProducts(periodSales)
    .sort((a, b) => b[productSort] - a[productSort] || b.total - a.total)
    .slice(0, TOP_LIMIT);

  // Semanas y meses que tienen ventas visibles, para poder quitarlos.
  const periodOptions = (startOf: (d: Date) => Date, label: (d: Date) => string) => {
    const seen = new Map<string, string>();
    for (const sale of [...visibleSales].reverse()) {
      const start = startOf(sale.date);
      if (!seen.has(start.toISOString())) seen.set(start.toISOString(), label(start));
    }
    return [...seen.entries()].map(([value, text]) => ({ value, text }));
  };
  const weekOptions = periodOptions(startOfWeek, weekLabel);
  const monthOptions = periodOptions(startOfMonth, (d) => monthLabel(d).replace(/^./, (c) => c.toUpperCase()));
  const selectedWeek = weekOptions.find((o) => o.value === weekToHide) ?? weekOptions[0];
  const selectedMonth = monthOptions.find((o) => o.value === monthToHide) ?? monthOptions[0];

  const hidePeriod = async (desde: Date, hasta: Date, etiqueta: string) => {
    const count = visibleSales.filter((s) => s.date >= desde && s.date < hasta).length;
    const question =
      `¿Quitar de las gráficas "${etiqueta}"? (${count} ${count === 1 ? 'venta' : 'ventas'})\n\n` +
      'Los pedidos NO se borran: siguen en "Pedidos de la tienda", en "Pedidos" y en el historial de los clientes. ' +
      'Puedes volver a mostrarlos cuando quieras.';
    if (!window.confirm(question)) return;

    setBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await salesStatsService.hide(desde, hasta, etiqueta);
      setActionMessage(`Listo: "${etiqueta}" ya no aparece en las gráficas.`);
    } catch (err) {
      setActionError(firestoreErrorMessage(err, 'No se pudo quitar ese periodo. Inténtalo de nuevo.'));
    } finally {
      setBusy(false);
    }
  };

  const restore = async (period: HiddenStatsPeriod) => {
    setBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await salesStatsService.restore(period.id);
      setActionMessage(`"${period.etiqueta}" vuelve a aparecer en las gráficas.`);
    } catch (err) {
      setActionError(firestoreErrorMessage(err, 'No se pudo restaurar ese periodo.'));
    } finally {
      setBusy(false);
    }
  };

  const pillClass = (active: boolean) =>
    `px-4 py-2 rounded-full text-xs font-bold transition-all ${
      active
        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/20'
        : 'bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-800 hover:border-indigo-400'
    }`;
  const selectClass =
    'w-full min-w-0 px-3 py-2.5 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl text-sm font-medium text-gray-800 dark:text-gray-100 outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60';
  const dangerButton =
    'shrink-0 px-4 py-2.5 rounded-xl text-sm font-bold text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6 mb-8">
        <div>
          <span className="text-xs font-black text-indigo-500 uppercase tracking-widest">Panel de Control</span>
          <h1 className="text-3xl font-black text-gray-900 dark:text-white tracking-tight mt-1">
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-500 to-teal-500 font-black">Gráficas</span>
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Dinero generado y productos más vendidos. Cuentan los pedidos de la tienda no cancelados y los pedidos manuales pagados.
          </p>
        </div>
        <Link
          href="/admin"
          className="self-start md:self-auto text-xs font-bold text-gray-500 hover:text-indigo-500 dark:text-gray-400 dark:hover:text-indigo-400 border border-gray-200 dark:border-gray-800 px-5 py-2.5 rounded-full transition-all"
        >
          Volver a Administrar
        </Link>
      </div>

      {loadError && (
        <div role="alert" className="mb-6 p-4 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 rounded-2xl text-red-600 dark:text-red-400 text-sm font-semibold">
          {loadError}
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-col gap-3 mb-8">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Periodo">
          {RANGES.map((r) => (
            <button key={r.id} type="button" onClick={() => setRange(r.id)} aria-pressed={range === r.id} className={pillClass(range === r.id)}>
              {r.label}
            </button>
          ))}
        </div>
        {range === 'custom' && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
              Desde
              <input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className={`${selectClass} mt-1 block`} />
            </label>
            <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
              Hasta
              <input type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className={`${selectClass} mt-1 block`} />
            </label>
          </div>
        )}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de venta">
          {SOURCES.map((s) => (
            <button key={s.id} type="button" onClick={() => setSource(s.id)} aria-pressed={source === s.id} className={pillClass(source === s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="py-20 text-center">
          <div className="inline-block w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="mt-3 text-sm text-gray-500">Cargando ventas…</p>
        </div>
      ) : (
        <>
          {/* Resumen */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            <div className={`${cardClass} p-5 col-span-2 lg:col-span-1`}>
              <span className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Dinero generado</span>
              <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{formatCOP(totalMoney)}</span>
              {source === 'todas' && (
                <p className="text-xs text-gray-400 mt-1">
                  Tienda {formatCOP(moneyBySource('tienda'))} · Manuales {formatCOP(moneyBySource('manual'))}
                </p>
              )}
            </div>
            <div className={`${cardClass} p-5`}>
              <span className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Ventas</span>
              <span className="text-2xl font-black text-indigo-600 dark:text-indigo-400">{periodSales.length}</span>
            </div>
            <div className={`${cardClass} p-5`}>
              <span className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Unidades vendidas</span>
              <span className="text-2xl font-black text-purple-600 dark:text-purple-400">{totalUnits}</span>
            </div>
            <div className={`${cardClass} p-5 col-span-2 lg:col-span-1`}>
              <span className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Promedio por venta</span>
              <span className="text-2xl font-black text-gray-800 dark:text-gray-100">
                {formatCOP(periodSales.length ? totalMoney / periodSales.length : 0)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-5 gap-6 mb-8">
            {/* Dinero por fecha */}
            <section className={`${cardClass} p-6 xl:col-span-3`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-6">
                <h2 className="text-lg font-black text-gray-900 dark:text-white">
                  Dinero generado por {grouping === 'dia' ? 'día' : grouping}
                </h2>
                <span className="text-xs font-semibold text-gray-400">
                  {dayFormat.format(from)} – {dayFormat.format(to)}
                </span>
              </div>
              <MoneyChart buckets={buckets} />
            </section>

            {/* Más vendidos */}
            <section className={`${cardClass} p-6 xl:col-span-2`}>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                <h2 className="text-lg font-black text-gray-900 dark:text-white">Más vendidos</h2>
                <div className="flex rounded-full border border-gray-200 dark:border-gray-800 p-0.5" role="group" aria-label="Ordenar productos por">
                  {(['unidades', 'total'] as ProductSort[]).map((sort) => (
                    <button
                      key={sort}
                      type="button"
                      onClick={() => setProductSort(sort)}
                      aria-pressed={productSort === sort}
                      className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${productSort === sort ? 'bg-indigo-600 text-white' : 'text-gray-500 dark:text-gray-400'}`}
                    >
                      {sort === 'unidades' ? 'Unidades' : 'Dinero'}
                    </button>
                  ))}
                </div>
              </div>
              <ProductsChart products={products} sort={productSort} />
            </section>
          </div>

          {/* Quitar de las gráficas */}
          <section className={`${cardClass} p-6`}>
            <h2 className="text-lg font-black text-gray-900 dark:text-white">Limpiar gráficas</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 mb-5">
              Quita una semana, un mes o todo de las gráficas. Los pedidos no se borran y puedes volver a mostrarlos abajo.
            </p>

            {actionError && (
              <div role="alert" className="mb-4 p-3 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 rounded-xl text-red-600 dark:text-red-400 text-sm font-semibold">
                {actionError}
              </div>
            )}
            {actionMessage && (
              <div role="status" className="mb-4 p-3 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 rounded-xl text-emerald-700 dark:text-emerald-400 text-sm font-semibold">
                {actionMessage}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div>
                <label htmlFor="ocultar-semana" className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Una semana</label>
                <div className="flex gap-2">
                  <select id="ocultar-semana" value={selectedWeek?.value ?? ''} onChange={(e) => setWeekToHide(e.target.value)} disabled={!selectedWeek || busy} className={selectClass}>
                    {weekOptions.length === 0 && <option value="">No hay semanas con ventas</option>}
                    {weekOptions.map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedWeek || busy}
                    onClick={() => selectedWeek && hidePeriod(new Date(selectedWeek.value), addDays(new Date(selectedWeek.value), 7), `Semana ${selectedWeek.text}`)}
                    className={dangerButton}
                  >
                    Quitar
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="ocultar-mes" className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Un mes</label>
                <div className="flex gap-2">
                  <select id="ocultar-mes" value={selectedMonth?.value ?? ''} onChange={(e) => setMonthToHide(e.target.value)} disabled={!selectedMonth || busy} className={selectClass}>
                    {monthOptions.length === 0 && <option value="">No hay meses con ventas</option>}
                    {monthOptions.map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedMonth || busy}
                    onClick={() => selectedMonth && hidePeriod(new Date(selectedMonth.value), addMonths(new Date(selectedMonth.value), 1), selectedMonth.text)}
                    className={dangerButton}
                  >
                    Quitar
                  </button>
                </div>
              </div>
              <div>
                <span className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Todo</span>
                <button
                  type="button"
                  disabled={visibleSales.length === 0 || busy}
                  onClick={() => {
                    const until = new Date();
                    hidePeriod(new Date(0), until, `Todo hasta el ${dayFormat.format(until)}`);
                  }}
                  className={`${dangerButton} w-full`}
                >
                  Quitar todo y empezar de cero
                </button>
              </div>
            </div>

            {hidden.length > 0 && (
              <div className="mt-6 pt-5 border-t border-gray-100 dark:border-gray-800">
                <h3 className="text-sm font-bold text-gray-700 dark:text-gray-200 mb-3">Quitado de las gráficas</h3>
                <ul className="space-y-2">
                  {hidden.map((period) => {
                    const count = allSales.filter((s) => isHidden(s, [period])).length;
                    return (
                      <li key={period.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-gray-50 dark:bg-gray-950 border border-gray-100 dark:border-gray-800">
                        <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                          {period.etiqueta}
                          <span className="font-normal text-gray-400"> · {count} {count === 1 ? 'venta' : 'ventas'}</span>
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => restore(period)}
                          className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
                        >
                          Volver a mostrar
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

