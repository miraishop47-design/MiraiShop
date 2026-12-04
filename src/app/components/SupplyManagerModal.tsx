'use client';

import React, { useEffect, useState } from 'react';
import { Accessory } from '../../domain/entities/Accessory';
import { Filament } from '../../domain/entities/Filament';
import {
  MAX_SUPPLY_NAME_LENGTH,
  accessoryUnitPrice,
  supplyService,
} from '../../application/services/supplyService';
import { firestoreErrorMessage } from '../../application/utils/firestoreErrors';
import { formatCOP } from './OrderHistoryList';

export type SupplyTab = 'filamentos' | 'accesorios';

interface SupplyManagerModalProps {
  initialTab: SupplyTab;
  onClose: () => void;
  filaments: Filament[];
  accessories: Accessory[];
  loadError?: string | null;
}

const TABS: { id: SupplyTab; label: string }[] = [
  { id: 'filamentos', label: '🧵 Filamentos' },
  { id: 'accesorios', label: '🔑 Accesorios' },
];

const inputClass =
  'w-full min-w-0 px-4 py-3 bg-gray-50/50 dark:bg-gray-950/50 border border-gray-200 dark:border-gray-800 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-gray-900 dark:text-white outline-none transition-all font-medium';
const labelClass = 'block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider ml-1 mb-2';

/** Pesos enteros: así "56.000" se guarda como 56000 y no como 56. */
const onlyDigits = (value: string) => value.replace(/\D/g, '');
const toPesos = (value: string) => (value ? Number(value) : NaN);

/**
 * Se monta solo mientras está abierto, así que el formulario siempre
 * empieza limpio y en la pestaña pedida.
 */
export default function SupplyManagerModal({
  initialTab,
  onClose,
  filaments,
  accessories,
  loadError,
}: SupplyManagerModalProps) {
  const [tab, setTab] = useState<SupplyTab>(initialTab);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  // Filamentos: precio del kilo. Accesorios: precio de compra por unidad.
  const [cost, setCost] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isFilament = tab === 'filamentos';
  const items: (Filament | Accessory)[] = isFilament ? filaments : accessories;

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setCost('');
    setSalePrice('');
  };

  const clearMessages = () => {
    setError(null);
    setSuccess(null);
  };

  const changeTab = (next: SupplyTab) => {
    if (next === tab) return;
    setTab(next);
    resetForm();
    clearMessages();
  };

  const startEditing = (item: Filament | Accessory) => {
    clearMessages();
    setEditingId(item.id);
    setName(item.nombre);
    if ('precioKg' in item) {
      setCost(String(Math.round(item.precioKg)));
      setSalePrice('');
    } else {
      setCost(String(Math.round(item.costo)));
      setSalePrice(item.precioVenta === null ? '' : String(Math.round(item.precioVenta)));
    }
    document.getElementById('supply-name')?.focus();
  };

  const save = async () => {
    clearMessages();
    setSaving(true);
    try {
      if (isFilament) {
        await supplyService.saveFilament({ nombre: name, precioKg: toPesos(cost) }, filaments, editingId);
      } else {
        await supplyService.saveAccessory(
          { nombre: name, costo: toPesos(cost), precioVenta: salePrice ? toPesos(salePrice) : null },
          accessories,
          editingId
        );
      }
      setSuccess(editingId ? 'Cambios guardados.' : `"${name.trim()}" guardado.`);
      resetForm();
    } catch (err) {
      setError(firestoreErrorMessage(err, 'No se pudo guardar. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: Filament | Accessory) => {
    if (!window.confirm(`¿Eliminar "${item.nombre}"?`)) return;

    clearMessages();
    setDeletingId(item.id);
    try {
      await (isFilament ? supplyService.deleteFilament(item.id) : supplyService.deleteAccessory(item.id));
      if (editingId === item.id) resetForm();
      setSuccess(`"${item.nombre}" eliminado.`);
    } catch (err) {
      setError(firestoreErrorMessage(err, 'No se pudo eliminar. Inténtalo de nuevo.'));
    } finally {
      setDeletingId(null);
    }
  };

  const unitProfit = !isFilament && cost && salePrice ? toPesos(salePrice) - toPesos(cost) : null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 print:hidden">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="supply-manager-title"
        className="relative w-full max-w-lg max-h-[90vh] flex flex-col bg-white dark:bg-gray-900 rounded-3xl border border-gray-200/50 dark:border-gray-800/50 shadow-2xl"
      >
        {/* Header */}
        <div className="p-6 pb-4 border-b border-gray-100 dark:border-gray-800 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="supply-manager-title" className="text-xl font-bold text-gray-900 dark:text-white">
                Filamentos y accesorios
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                La calculadora usa estos precios automáticamente. Solo tú puedes verlos.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="w-9 h-9 flex-shrink-0 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 hover:text-gray-800 dark:hover:text-white transition-colors"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-gray-100 dark:bg-gray-800">
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                disabled={saving}
                onClick={() => changeTab(id)}
                className={`py-2 rounded-lg text-sm font-bold transition-colors ${
                  tab === id
                    ? 'bg-white dark:bg-gray-950 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
            className="space-y-4"
          >
            <div>
              <label htmlFor="supply-name" className={labelClass}>
                {isFilament ? 'Nombre del filamento' : 'Nombre del accesorio'}
              </label>
              <input
                id="supply-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={MAX_SUPPLY_NAME_LENGTH}
                placeholder={isFilament ? 'Ej. PLA Negro' : 'Ej. Tag NFC'}
                className={inputClass}
              />
            </div>

            <div className={isFilament ? '' : 'grid grid-cols-1 sm:grid-cols-2 gap-4'}>
              <div>
                <label htmlFor="supply-cost" className={labelClass}>
                  {isFilament ? 'Precio del rollo por kilo' : 'Lo conseguí a (c/u)'}
                </label>
                <input
                  id="supply-cost"
                  type="text"
                  inputMode="numeric"
                  value={cost}
                  onChange={(e) => setCost(onlyDigits(e.target.value))}
                  placeholder={isFilament ? '56000' : '1500'}
                  className={inputClass}
                />
              </div>
              {!isFilament && (
                <div>
                  <label htmlFor="supply-sale-price" className={labelClass}>
                    Lo vendo a (c/u)
                  </label>
                  <input
                    id="supply-sale-price"
                    type="text"
                    inputMode="numeric"
                    value={salePrice}
                    onChange={(e) => setSalePrice(onlyDigits(e.target.value))}
                    placeholder="Opcional"
                    className={inputClass}
                  />
                </div>
              )}
            </div>

            {!isFilament && (
              <p
                className={`text-xs ml-1 ${
                  unitProfit !== null && unitProfit < 0
                    ? 'text-red-600 dark:text-red-400 font-bold'
                    : 'text-gray-500 dark:text-gray-400'
                }`}
              >
                {unitProfit === null
                  ? 'Si no pones precio de venta, se cobra al mismo precio que lo conseguiste.'
                  : unitProfit < 0
                    ? `Lo venderías por debajo del costo: pierdes ${formatCOP(-unitProfit)} por unidad.`
                    : `Ganas ${formatCOP(unitProfit)} por unidad.`}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving || !name.trim() || !cost}
                className="flex-1 px-5 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold text-sm shadow-lg shadow-indigo-500/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? 'Guardando…' : editingId ? 'Guardar cambios' : isFilament ? 'Guardar filamento' : 'Guardar accesorio'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  disabled={saving}
                  className="px-5 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 font-bold text-sm hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors disabled:opacity-50"
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>

          {(error || loadError) && (
            <div role="alert" className="p-3 bg-red-100/50 dark:bg-red-900/30 border border-red-500/50 rounded-xl text-red-600 dark:text-red-400 text-sm font-medium">
              {error || loadError}
            </div>
          )}
          {success && !error && (
            <div role="status" className="p-3 bg-emerald-100/50 dark:bg-emerald-900/30 border border-emerald-500/50 rounded-xl text-emerald-600 dark:text-emerald-400 text-sm font-medium">
              {success}
            </div>
          )}

          <section className="space-y-2">
            <h3 className="text-xs font-black uppercase tracking-widest text-indigo-500 dark:text-indigo-400">
              Guardados ({items.length})
            </h3>
            {items.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {isFilament ? 'Todavía no has guardado filamentos.' : 'Todavía no has guardado accesorios.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border ${
                      editingId === item.id
                        ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30'
                        : 'border-gray-200 dark:border-gray-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-800 dark:text-gray-200 break-words">{item.nombre}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        {'precioKg' in item
                          ? `${formatCOP(item.precioKg)} por kilo`
                          : item.precioVenta === null
                            ? `${formatCOP(item.costo)} c/u · se cobra al costo`
                            : `Costo ${formatCOP(item.costo)} · Venta ${formatCOP(accessoryUnitPrice(item))}`}
                      </p>
                    </div>
                    <div className="flex flex-shrink-0 gap-3">
                      <button
                        type="button"
                        onClick={() => startEditing(item)}
                        disabled={saving || deletingId === item.id}
                        aria-label={`Editar ${item.nombre}`}
                        className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(item)}
                        disabled={saving || deletingId === item.id}
                        aria-label={`Eliminar ${item.nombre}`}
                        className="text-xs font-bold text-red-500 hover:text-red-600 disabled:opacity-50"
                      >
                        {deletingId === item.id ? 'Eliminando…' : 'Eliminar'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
