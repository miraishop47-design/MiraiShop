'use client';

import React from 'react';
import { BillSettings, EnergySettings, PRINT_MATERIALS, PrintMaterial, PrinterSettings } from '../../domain/entities/EnergySettings';
import { costoMensualImpresora, factura, tariffFromBill, tramoDe, tramos } from '../../application/utils/energyCost';

interface EnergySettingsPanelProps {
  settings: EnergySettings;
  onChange: (settings: EnergySettings) => void;
  onSave: () => void;
  onDiscard: () => void;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  message: string | null;
  formatCOP: (value: number) => string;
}

const inputClass =
  'w-full p-2.5 border border-slate-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm focus:ring-2 focus:ring-blue-500 outline-none';
const labelClass = 'block text-xs font-semibold text-slate-500 dark:text-gray-400 uppercase mb-1.5';

const fmtKWh = (value: number) => value.toLocaleString('es-CO', { maximumFractionDigits: 2 });

function NumberField({
  id,
  label,
  value,
  unit,
  hint,
  onChange,
}: {
  id: string;
  label: React.ReactNode;
  value: number;
  unit: string;
  hint?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="number"
          step="any"
          min="0"
          value={Number.isNaN(value) ? '' : value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className={inputClass}
        />
        <span className="shrink-0 text-xs font-semibold text-slate-400 w-14">{unit}</span>
      </div>
      {hint && <p className="text-[11px] text-slate-400 mt-1">{hint}</p>}
    </div>
  );
}

/**
 * "Datos del recibo": la impresora y la tarifa de la luz. Todo editable porque
 * cambia con cada recibo. Los cálculos viven en energyCost.ts.
 */
export default function EnergySettingsPanel({
  settings,
  onChange,
  onSave,
  onDiscard,
  dirty,
  saving,
  error,
  message,
  formatCOP,
}: EnergySettingsPanelProps) {
  const { impresora, recibo } = settings;
  const setPrinter = (changes: Partial<PrinterSettings>) => onChange({ ...settings, impresora: { ...impresora, ...changes } });
  const setBill = (changes: Partial<BillSettings>) => onChange({ ...settings, recibo: { ...recibo, ...changes } });
  const setWatts = (material: PrintMaterial, watts: number) =>
    setPrinter({
      wattsPorMaterial: { ...impresora.wattsPorMaterial, [material]: watts },
      // Si escribes el valor, deja de ser provisional.
      estimados: impresora.estimados.filter((m) => m !== material),
    });

  const tariff = tariffFromBill(recibo);
  const allFinite = Object.values(recibo).every((v) => typeof v === 'boolean' || Number.isFinite(v));
  const listaTramos = allFinite ? tramos(tariff) : [];
  const tramoCasa = allFinite ? tramoDe(recibo.consumoMensualCasa, tariff) : null;
  const mensual = allFinite ? costoMensualImpresora(recibo.kWhImpresoraMes, recibo.consumoMensualCasa, tariff) : null;

  return (
    <div className="bg-slate-50 dark:bg-gray-800/60 border border-slate-200 dark:border-gray-700 rounded-2xl p-5 space-y-6">
      {/* Impresora */}
      <section>
        <h4 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-3">🖨️ Impresora</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="energia-impresora" className={labelClass}>Modelo</label>
            <input id="energia-impresora" type="text" maxLength={60} value={impresora.nombre} onChange={(e) => setPrinter({ nombre: e.target.value })} className={inputClass} />
          </div>
          {PRINT_MATERIALS.map((material) => (
            <NumberField
              key={material}
              id={`energia-w-${material}`}
              label={
                <>
                  {material} imprimiendo
                  {impresora.estimados.includes(material) && (
                    <span className="ml-2 normal-case px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 text-[10px] font-bold">estimado</span>
                  )}
                </>
              }
              value={impresora.wattsPorMaterial[material]}
              unit="W"
              hint={impresora.estimados.includes(material) ? 'El fabricante no publica este dato: es un valor provisional.' : undefined}
              onChange={(w) => setWatts(material, w)}
            />
          ))}
          <div className="sm:col-span-2 flex flex-wrap items-end gap-4">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer pb-2.5">
              <input type="checkbox" checked={impresora.usaAms} onChange={(e) => setPrinter({ usaAms: e.target.checked })} className="w-4 h-4 accent-blue-600" />
              Uso el AMS lite
            </label>
            <div className="flex-1 min-w-40">
              <NumberField id="energia-w-ams" label="AMS lite trabajando" value={impresora.wattsAms} unit="W" onChange={(w) => setPrinter({ wattsAms: w })} />
            </div>
          </div>
          <NumberField id="energia-espera-impresora" label="Impresora en espera" value={impresora.esperaImpresora} unit="W" onChange={(w) => setPrinter({ esperaImpresora: w })} />
          <NumberField id="energia-espera-ams" label="AMS lite en espera" value={impresora.esperaAms} unit="W" onChange={(w) => setPrinter({ esperaAms: w })} />
        </div>
        <p className="text-xs text-slate-400 mt-3">
          Se usa la potencia promedio imprimiendo, no la máxima (350 W a 110 V), que es solo un pico de calentamiento. Los datos en espera quedan de referencia: no entran al costo de las piezas.
        </p>
      </section>

      {/* Recibo */}
      <section>
        <h4 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-3">🧾 Recibo de luz</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <NumberField id="recibo-costo" label="Costo unitario" value={recibo.costoUnitario} unit="COP/kWh" onChange={(v) => setBill({ costoUnitario: v })} />
          <NumberField id="recibo-subsidio" label="Subsidio" value={recibo.porcentajeSubsidio} unit="%" onChange={(v) => setBill({ porcentajeSubsidio: v })} />
          <NumberField id="recibo-subsistencia" label="Consumo de subsistencia" value={recibo.consumoSubsistencia} unit="kWh/mes" hint="Los kWh del mes que tienen subsidio." onChange={(v) => setBill({ consumoSubsistencia: v })} />
          <NumberField id="recibo-alumbrado" label="Alumbrado público" value={recibo.alumbradoPublico} unit="%" hint="Sobre el consumo sin subsidio." onChange={(v) => setBill({ alumbradoPublico: v })} />
        </div>

        <div className="mt-4 p-4 rounded-xl border border-slate-200 dark:border-gray-700 bg-white/60 dark:bg-gray-900/40">
          <label className="flex items-start gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input type="checkbox" checked={recibo.cobroAdicionalActivo} onChange={(e) => setBill({ cobroAdicionalActivo: e.target.checked })} className="w-4 h-4 mt-0.5 accent-blue-600" />
            <span>
              Cobro adicional por exceso de consumo
              <span className="block text-xs font-normal text-slate-400">Programa temporal (Resolución CREG 101 120 de 2026). Desmárcalo cuando deje de aparecer en el recibo.</span>
            </span>
          </label>
          {recibo.cobroAdicionalActivo && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
              <NumberField id="recibo-meta" label="Meta de consumo" value={recibo.metaConsumo} unit="kWh" onChange={(v) => setBill({ metaConsumo: v })} />
              <NumberField
                id="recibo-umbral"
                label="Umbral de cobro"
                value={recibo.umbralCobro}
                unit="% meta"
                hint={Number.isFinite(recibo.metaConsumo * recibo.umbralCobro) ? `= ${fmtKWh((recibo.metaConsumo * recibo.umbralCobro) / 100)} kWh` : undefined}
                onChange={(v) => setBill({ umbralCobro: v })}
              />
              <NumberField id="recibo-recargo" label="Recargo" value={recibo.recargo} unit="%" hint="Solo sobre los kWh que pasen el umbral." onChange={(v) => setBill({ recargo: v })} />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          <NumberField id="recibo-casa" label="Consumo mensual de la casa" value={recibo.consumoMensualCasa} unit="kWh" hint="El total del recibo, impresora incluida." onChange={(v) => setBill({ consumoMensualCasa: v })} />
          <NumberField id="recibo-impresora-mes" label="Consumo mensual de la impresora" value={recibo.kWhImpresoraMes} unit="kWh" hint="Para saber cuánto te sube el recibo al mes." onChange={(v) => setBill({ kWhImpresoraMes: v })} />
        </div>
      </section>

      {/* Resultados del recibo */}
      {allFinite && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-700">
            <h4 className="text-xs font-bold text-slate-500 dark:text-gray-400 uppercase mb-3">Precio de cada kWh adicional</h4>
            <ul className="space-y-1.5 text-sm">
              {listaTramos.map((tramo) => {
                const actual = tramoCasa?.etiqueta === tramo.etiqueta;
                return (
                  <li key={tramo.etiqueta} className={`flex justify-between gap-3 px-2 py-1 rounded-lg ${actual ? 'bg-blue-50 dark:bg-blue-900/30 font-bold text-blue-700 dark:text-blue-300' : 'text-slate-600 dark:text-gray-300'}`}>
                    <span>{tramo.etiqueta}{actual && ' · tu casa'}</span>
                    <span>{formatCOP(tramo.precio)}</span>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-slate-400 mt-3">
              Recibo calculado con {fmtKWh(recibo.consumoMensualCasa)} kWh: <strong className="text-slate-600 dark:text-gray-300">{formatCOP(factura(recibo.consumoMensualCasa, tariff))}</strong>
            </p>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-700">
            <h4 className="text-xs font-bold text-slate-500 dark:text-gray-400 uppercase mb-3">Costo mensual de la impresora</h4>
            {mensual?.ok ? (
              <>
                <p className="text-2xl font-black text-slate-900 dark:text-white">{formatCOP(mensual.costo)}</p>
                <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                  {fmtKWh(mensual.kWh)} kWh · {formatCOP(mensual.precioPromedio)} por kWh en promedio
                </p>
                <p className="text-xs text-slate-400 mt-2">
                  Recibo con impresora {formatCOP(mensual.conImpresora)} − sin impresora {formatCOP(mensual.sinImpresora)}.
                </p>
              </>
            ) : (
              <p role="alert" className="text-sm font-semibold text-red-600 dark:text-red-400">{mensual?.error}</p>
            )}
          </div>
        </section>
      )}

      {error && (
        <div role="alert" className="p-3 bg-red-100/50 dark:bg-red-900/30 border border-red-500/50 rounded-xl text-red-600 dark:text-red-400 text-sm font-medium">{error}</div>
      )}
      {message && !dirty && (
        <div role="status" className="p-3 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-300 dark:border-emerald-800 rounded-xl text-emerald-700 dark:text-emerald-400 text-sm font-medium">{message}</div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onSave}
          disabled={!dirty || saving}
          className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {saving ? 'Guardando…' : 'Guardar datos del recibo'}
        </button>
        {dirty && (
          <>
            <button type="button" onClick={onDiscard} disabled={saving} className="text-sm font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">
              Descartar cambios
            </button>
            <span className="text-xs text-amber-600 dark:text-amber-400">Cambios sin guardar: la calculadora ya los está usando.</span>
          </>
        )}
      </div>
    </div>
  );
}
