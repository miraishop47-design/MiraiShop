'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../context/AuthContext';
import { isAdminUser } from '../../../application/utils/roles';
import { firestoreErrorMessage } from '../../../application/utils/firestoreErrors';
import { MAX_MANUAL_ORDER_TEXT, manualOrderService } from '../../../application/services/manualOrderService';
import { ManualOrder, ManualOrderStage } from '../../../domain/entities/ManualOrder';
import { formatCOP, formatOrderDate } from '../../components/OrderHistoryList';

const STAGES: { id: ManualOrderStage; title: string; description: string; empty: string }[] = [
  {
    id: 'pedido',
    title: 'Pedido',
    description: 'Lo pidieron y aún no se entrega.',
    empty: 'No hay pedidos por entregar.',
  },
  {
    id: 'entregado',
    title: 'Entregado',
    description: 'Ya está en manos del cliente.',
    empty: 'Todavía no has entregado pedidos.',
  },
];

const inputClass =
  'w-full min-w-0 px-4 py-3 bg-gray-50/50 dark:bg-gray-950/50 border border-gray-200 dark:border-gray-800 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-gray-900 dark:text-white outline-none transition-all font-medium';
const labelClass = 'block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider ml-1 mb-2';

/** Pesos enteros: así "25.000" se guarda como 25000 y no como 25. */
const onlyDigits = (value: string) => value.replace(/\D/g, '');

const EMPTY_FORM = { objeto: '', persona: '', precio: '', pagado: false };

function PaidSelect({
  id,
  value,
  disabled,
  onChange,
}: {
  id: string;
  value: boolean;
  disabled?: boolean;
  onChange: (pagado: boolean) => void;
}) {
  return (
    <select
      id={id}
      value={value ? 'si' : 'no'}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === 'si')}
      className={`w-full px-3 py-2 rounded-xl border text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500 transition-colors disabled:opacity-60 ${
        value
          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
          : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300'
      }`}
    >
      <option value="no">No pagado</option>
      <option value="si">Pagado</option>
    </select>
  );
}

function ManualOrderCard({
  order,
  busy,
  editing,
  onPaidChange,
  onStageChange,
  onEdit,
  onDelete,
}: {
  order: ManualOrder;
  busy: boolean;
  editing: boolean;
  onPaidChange: (pagado: boolean) => void;
  onStageChange: (etapa: ManualOrderStage) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const delivered = order.etapa === 'entregado';
  const paidId = `pago-${order.id}`;

  return (
    <li
      className={`rounded-2xl border bg-white dark:bg-gray-900 p-5 space-y-4 transition-colors ${
        editing ? 'border-indigo-500 ring-2 ring-indigo-500/20' : 'border-gray-200 dark:border-gray-800'
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-base font-bold text-gray-900 dark:text-white break-words">{order.objeto}</p>
          <p className="text-sm text-gray-600 dark:text-gray-300 break-words">{order.persona}</p>
          <p className="text-xs text-gray-400 mt-1">
            Pedido el {formatOrderDate(order.createdAt)}
            {delivered && order.entregadoAt && <> · Entregado el {formatOrderDate(order.entregadoAt)}</>}
          </p>
        </div>
        <span className="text-lg font-black text-gray-900 dark:text-white whitespace-nowrap">{formatCOP(order.precio)}</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
        <div>
          <label htmlFor={paidId} className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">
            Pago
          </label>
          <PaidSelect id={paidId} value={order.pagado} disabled={busy} onChange={onPaidChange} />
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => onStageChange(delivered ? 'pedido' : 'entregado')}
          className={`w-full px-3 py-2 rounded-xl text-sm font-bold transition-all active:scale-[0.98] disabled:opacity-60 ${
            delivered
              ? 'border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
              : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-500/20'
          }`}
        >
          {delivered ? '← Volver a pedido' : 'Marcar entregado →'}
        </button>
      </div>

      <div className="flex justify-end gap-4 pt-1 border-t border-gray-100 dark:border-gray-800">
        <button
          type="button"
          onClick={onEdit}
          disabled={busy}
          aria-label={`Editar el pedido de ${order.persona}`}
          className="pt-3 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
        >
          Editar
        </button>
        <button
          type="button"
          onClick={onDelete}
          disabled={busy}
          aria-label={`Eliminar el pedido de ${order.persona}`}
          className="pt-3 text-xs font-bold text-red-500 hover:text-red-600 disabled:opacity-50"
        >
          Eliminar
        </button>
      </div>
    </li>
  );
}

export default function AdminManualOrdersPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const isAdmin = !loading && isAdminUser(user);

  const [orders, setOrders] = useState<ManualOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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
    return manualOrderService.subscribe(
      (items) => {
        setOrders(items);
        setOrdersLoading(false);
        setLoadError(null);
      },
      (err) => {
        console.warn('[MiraiShop] No se pudieron cargar los pedidos:', err.message);
        setLoadError(firestoreErrorMessage(err, 'No se pudieron cargar los pedidos.'));
        setOrdersLoading(false);
      }
    );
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

  const pendingOrders = orders.filter((o) => o.etapa === 'pedido');
  const deliveredOrders = orders.filter((o) => o.etapa === 'entregado');
  const unpaid = orders.filter((o) => !o.pagado);
  const unpaidTotal = unpaid.reduce((sum, o) => sum + o.precio, 0);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
  };

  const save = async () => {
    setFormError(null);
    setSuccess(null);
    setSaving(true);
    const input = {
      objeto: form.objeto,
      persona: form.persona,
      precio: form.precio ? Number(form.precio) : NaN,
      pagado: form.pagado,
    };
    try {
      if (editingId) {
        await manualOrderService.update(editingId, input);
        setSuccess('Cambios guardados.');
      } else {
        await manualOrderService.create(input);
        setSuccess(`Pedido de ${input.persona.trim()} registrado.`);
      }
      resetForm();
    } catch (err) {
      setFormError(firestoreErrorMessage(err, 'No se pudo guardar el pedido. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  };

  const startEditing = (order: ManualOrder) => {
    setFormError(null);
    setSuccess(null);
    setEditingId(order.id);
    setForm({ objeto: order.objeto, persona: order.persona, precio: String(Math.round(order.precio)), pagado: order.pagado });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /** Cambios rápidos desde la tarjeta: pago, fase o eliminar. */
  const runAction = async (id: string, action: () => Promise<void>, fallback: string) => {
    setActionError(null);
    setBusyId(id);
    try {
      await action();
    } catch (err) {
      setActionError(firestoreErrorMessage(err, fallback));
    } finally {
      setBusyId(null);
    }
  };

  const remove = (order: ManualOrder) => {
    if (!window.confirm(`¿Eliminar el pedido de ${order.persona} (${order.objeto})?`)) return;
    runAction(
      order.id,
      async () => {
        await manualOrderService.delete(order.id);
        if (editingId === order.id) resetForm();
      },
      'No se pudo eliminar el pedido.'
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6 mb-10">
        <div>
          <span className="text-xs font-black text-indigo-500 uppercase tracking-widest">Panel de Control</span>
          <h1 className="text-3xl font-black text-gray-900 dark:text-white tracking-tight mt-1">
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-500 to-purple-500 font-black">Pedidos</span>
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Pedidos que te hacen en persona o por mensaje. Los de la tienda están en &quot;Pedidos de la tienda&quot;.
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

      {/* Resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-10">
        <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-5 rounded-3xl shadow-sm">
          <span className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Por entregar</span>
          <span className="text-2xl font-black text-indigo-600 dark:text-indigo-400">{pendingOrders.length}</span>
        </div>
        <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-5 rounded-3xl shadow-sm">
          <span className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Entregados</span>
          <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{deliveredOrders.length}</span>
        </div>
        <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-5 rounded-3xl shadow-sm">
          <span className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Por cobrar</span>
          <span className="text-2xl font-black text-amber-600 dark:text-amber-400">{formatCOP(unpaidTotal)}</span>
          <p className="text-xs text-gray-400 mt-1">
            {unpaid.length === 0 ? 'Todo está pagado.' : `${unpaid.length} ${unpaid.length === 1 ? 'pedido sin pagar' : 'pedidos sin pagar'}`}
          </p>
        </div>
      </div>

      {/* Formulario */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        className={`mb-10 bg-white dark:bg-gray-900 p-6 rounded-3xl border shadow-md space-y-4 ${
          editingId ? 'border-indigo-500' : 'border-gray-200/50 dark:border-gray-800/50'
        }`}
      >
        <h2 className="text-xl font-bold text-gray-900 dark:text-white">{editingId ? 'Editar pedido' : 'Registrar pedido'}</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="pedido-objeto" className={labelClass}>Objeto</label>
            <input
              id="pedido-objeto"
              type="text"
              value={form.objeto}
              onChange={(e) => setForm({ ...form, objeto: e.target.value })}
              maxLength={MAX_MANUAL_ORDER_TEXT}
              placeholder="Ej. Llavero con tag NFC"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="pedido-persona" className={labelClass}>Persona</label>
            <input
              id="pedido-persona"
              type="text"
              value={form.persona}
              onChange={(e) => setForm({ ...form, persona: e.target.value })}
              maxLength={MAX_MANUAL_ORDER_TEXT}
              placeholder="Ej. Laura Gómez"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="pedido-precio" className={labelClass}>Precio</label>
            <input
              id="pedido-precio"
              type="text"
              inputMode="numeric"
              value={form.precio}
              onChange={(e) => setForm({ ...form, precio: onlyDigits(e.target.value) })}
              placeholder="25000"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="pedido-pago" className={labelClass}>Pago</label>
            <PaidSelect id="pedido-pago" value={form.pagado} onChange={(pagado) => setForm({ ...form, pagado })} />
          </div>
        </div>

        {formError && (
          <div role="alert" className="p-3 bg-red-100/50 dark:bg-red-900/30 border border-red-500/50 rounded-xl text-red-600 dark:text-red-400 text-sm font-medium">
            {formError}
          </div>
        )}
        {success && !formError && (
          <div role="status" className="p-3 bg-emerald-100/50 dark:bg-emerald-900/30 border border-emerald-500/50 rounded-xl text-emerald-600 dark:text-emerald-400 text-sm font-medium">
            {success}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={saving || !form.objeto.trim() || !form.persona.trim() || !form.precio}
            className="px-6 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold text-sm shadow-lg shadow-indigo-500/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? 'Guardando…' : editingId ? 'Guardar cambios' : 'Registrar pedido'}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              disabled={saving}
              className="px-6 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 font-bold text-sm hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors disabled:opacity-50"
            >
              Cancelar
            </button>
          )}
        </div>
      </form>

      {actionError && (
        <div role="alert" className="mb-6 p-4 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 rounded-2xl text-red-600 dark:text-red-400 text-sm font-semibold">
          {actionError}
        </div>
      )}

      {/* Fases */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {STAGES.map((stage) => {
          const items = stage.id === 'pedido' ? pendingOrders : deliveredOrders;
          return (
            <section key={stage.id} aria-labelledby={`fase-${stage.id}`} className="space-y-4">
              <div>
                <h2 id={`fase-${stage.id}`} className="text-lg font-black text-gray-900 dark:text-white">
                  {stage.title} <span className="text-gray-400 font-bold">({items.length})</span>
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400">{stage.description}</p>
              </div>

              {ordersLoading ? (
                <p className="text-sm text-gray-400 py-8 text-center">Cargando pedidos…</p>
              ) : items.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400 py-10 text-center border-2 border-dashed border-gray-200 dark:border-gray-800 rounded-2xl">
                  {stage.empty}
                </p>
              ) : (
                <ul className="space-y-4">
                  {items.map((order) => (
                    <ManualOrderCard
                      key={order.id}
                      order={order}
                      busy={busyId === order.id}
                      editing={editingId === order.id}
                      onPaidChange={(pagado) =>
                        runAction(order.id, () => manualOrderService.setPaid(order.id, pagado), 'No se pudo cambiar el pago.')
                      }
                      onStageChange={(etapa) =>
                        runAction(order.id, () => manualOrderService.setStage(order.id, etapa), 'No se pudo cambiar la fase.')
                      }
                      onEdit={() => startEditing(order)}
                      onDelete={() => remove(order)}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
