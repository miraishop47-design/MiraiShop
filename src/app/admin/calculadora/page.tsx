'use client';

import React, { useState, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../context/AuthContext';
import Link from 'next/link';
import { useSupplies } from '../../hooks/useSupplies';
import SupplyManagerModal, { SupplyTab } from '../../components/SupplyManagerModal';
import FilamentPicker from '../../components/FilamentPicker';
import { Accessory } from '../../../domain/entities/Accessory';
import { accessoryUnitPrice } from '../../../application/services/supplyService';
import { isSuperAdminEmail } from '../../../application/utils/roles';
import { useEnergySettings } from '../../hooks/useEnergySettings';
import EnergySettingsPanel from '../../components/EnergySettingsPanel';
import { EnergySettings, PRINT_MATERIALS, PrintMaterial } from '../../../domain/entities/EnergySettings';
import { energySettingsService } from '../../../application/services/energySettingsService';
import { firestoreErrorMessage } from '../../../application/utils/firestoreErrors';
import { costoEnergiaPieza, kWhImpresion, tariffFromBill, wattsImprimiendo } from '../../../application/utils/energyCost';

interface FilamentLine {
  id: string;
  weight: number;
  pricePerKg: number;
  /** Filamento guardado del que sale el precio. Sin valor = precio manual. */
  filamentId?: string;
}

/** Accesorio incluido en la pieza, con la cantidad que lleva cada unidad. */
type AccessoryLine = Pick<Accessory, 'id' | 'nombre' | 'costo' | 'precioVenta'> & { cantidad: number };

interface QuoteItem {
  id: string;
  nombre: string;
  materialType: string;
  materialColor: string;
  cantidad: number;
  precioUnitario: number;
  precioTotal: number;
  filaments: FilamentLine[];
  accessories: AccessoryLine[];
  time: number;
  /** Vatios imprimiendo (impresora + AMS) con los que se estimó la energía. */
  power: number;
  /** COP por kWh aplicado (el del tramo del recibo). */
  powerPrice: number;
  /** kWh medidos con enchufe medidor; null = se estimaron con los vatios. */
  kWhMedidos?: number | null;
  kWhEnergia?: number;
  margin: number;
  pesoTotalAcumulado: number;
  costoMaterialTotal: number;
  costoLuz: number;
  costoProduccion: number;
  costoReposicion: number;
  ganancia: number;
  /** Precio por unidad puesto a mano; null = el que calcula la app. */
  customUnitPrice: number | null;
  /** Gramos y horas de todas las piezas juntas (no se multiplican por la cantidad). */
  batchMode?: boolean;
}

type DocumentType = 'cotizacion' | 'factura';

const DOCUMENT_TEXTS: Record<DocumentType, { title: string; clientLabel: string; totalLabel: string; note?: string }> = {
  cotizacion: {
    title: 'Cotización',
    clientLabel: 'Cotizado a',
    totalLabel: 'TOTAL COTIZADO',
    note: 'Este documento es una cotización, no una factura.',
  },
  factura: {
    title: 'Factura',
    clientLabel: 'Facturado a',
    totalLabel: 'TOTAL FINAL',
  },
};

const createLocalId = () => Math.random().toString(36).substring(2, 9);

export default function CalculadoraPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const canAccess = !loading && isSuperAdminEmail(user?.email);

  useEffect(() => {
    if (!loading) {
      if (!user) {
        router.push('/auth/login');
      } else if (!canAccess) {
        router.push('/');
      }
    }
  }, [user, loading, canAccess, router]);

  // Filamentos y accesorios guardados
  const { filaments: savedFilaments, accessories: savedAccessories, error: suppliesError } = useSupplies(canAccess);
  const [managerTab, setManagerTab] = useState<SupplyTab | null>(null);

  // Impresora y recibo de luz guardados; el borrador es lo que se está editando.
  const { settings: savedEnergy, error: energyLoadError } = useEnergySettings(canAccess);
  const [energyDraft, setEnergyDraft] = useState<EnergySettings | null>(null);
  const [showEnergySettings, setShowEnergySettings] = useState(false);
  const [energySaving, setEnergySaving] = useState(false);
  const [energyError, setEnergyError] = useState<string | null>(null);
  const [energyMessage, setEnergyMessage] = useState<string | null>(null);

  // Invoice & Client Data
  const [documentType, setDocumentType] = useState<DocumentType>('factura');
  const [clientName, setClientName] = useState<string>('');
  const [clientEmail, setClientEmail] = useState<string>('');
  const [clientPhone, setClientPhone] = useState<string>('');
  const [clientAddress, setClientAddress] = useState<string>('');
  const [isFreeShipping, setIsFreeShipping] = useState<boolean>(true);
  const [shippingCost, setShippingCost] = useState<number>(0);

  // Current Form State
  const [nombre, setNombre] = useState<string>('');
  const [materialType, setMaterialType] = useState<string>('PLA');
  const [materialColor, setMaterialColor] = useState<string>('');
  const [filaments, setFilaments] = useState<FilamentLine[]>([{ id: '1', weight: 4, pricePerKg: 56000 }]);
  const [accessories, setAccessories] = useState<AccessoryLine[]>([]);
  const [time, setTime] = useState<number>(1.5);
  // kWh medidos con un enchufe medidor; null = estimarlos con los vatios del material.
  const [kWhMedidos, setKWhMedidos] = useState<number | null>(null);
  const [margin, setMargin] = useState<number>(150);
  const [quantity, setQuantity] = useState<number>(1);
  // Se guarda por unidad para que, al cambiar la cantidad, el total se ajuste en proporción.
  const [customUnitPrice, setCustomUnitPrice] = useState<number | null>(null);
  // Impresión en lote: los gramos y horas ya son de todas las piezas, así que no
  // se multiplican por la cantidad; la cantidad solo reparte el total por pieza.
  const [batchMode, setBatchMode] = useState(false);
  // En lote, el precio puesto a mano es el total (no cambia con la cantidad).
  const [fixedTotal, setFixedTotal] = useState<number | null>(null);
  // Lo que se está escribiendo en el valor total; null = el campo no tiene el foco.
  const [priceDraft, setPriceDraft] = useState<string | null>(null);

  // Quote Cart State
  const [quoteCart, setQuoteCart] = useState<QuoteItem[]>([]);
  const [editingQuoteId, setEditingQuoteId] = useState<string | null>(null);
  
  // Static Invoice Data
  const invoiceNumber = useState(() => Math.floor(Math.random() * 90000) + 10000)[0];
  const invoiceDate = new Date().toLocaleDateString('es-CO', { year: 'numeric', month: 'long', day: 'numeric' });

  if (!canAccess) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50/50 dark:bg-gray-950/50">
        <div className="text-center space-y-4">
          <div className="inline-block w-12 h-12 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-gray-500 dark:text-gray-400 font-medium">Verificando credenciales...</p>
        </div>
      </div>
    );
  }

  const formatCOP = (valor: number) => {
    // Espacio duro: evita que el "$" quede en una línea y el número en otra.
    return '$ ' + Math.round(valor).toLocaleString('es-CO');
  };

  const qty = quantity || 1;
  let costoMaterialUnitario = 0;
  let pesoUnitarioAcumulado = 0;

  // La pieza en edición siempre usa el precio guardado más reciente. Si el
  // insumo ya no existe en la lista, conserva el último precio que se tomó.
  const filamentLines: FilamentLine[] = filaments.map(line => {
    const saved = savedFilaments.find(f => f.id === line.filamentId);
    return saved ? { ...line, pricePerKg: saved.precioKg } : { ...line, filamentId: undefined };
  });

  const accessoryLines: AccessoryLine[] = accessories.map(line => {
    const saved = savedAccessories.find(a => a.id === line.id);
    return saved
      ? { ...line, nombre: saved.nombre, costo: saved.costo, precioVenta: saved.precioVenta }
      : line;
  });
  const includedAccessories = accessoryLines.filter(line => line.cantidad > 0);

  // Guardados + los de esta pieza que ya se eliminaron de la lista (para poder quitarlos).
  const accessoryOptions = [
    ...savedAccessories,
    ...accessoryLines.filter(line => !savedAccessories.some(a => a.id === line.id)),
  ];

  filamentLines.forEach(fil => {
    const w = fil.weight || 0;
    const p = fil.pricePerKg || 0;
    const pricePerGram = p / 1000;
    costoMaterialUnitario += w * pricePerGram;
    pesoUnitarioAcumulado += w;
  });

  // En lote lo escrito ya es de todas las piezas: no se vuelve a multiplicar.
  const printRuns = batchMode ? 1 : qty;
  const costoMaterialTotal = costoMaterialUnitario * printRuns;
  const pesoTotalAcumulado = pesoUnitarioAcumulado * printRuns;

  const tUnitario = time || 0;
  
  const mrg = margin || 0;

  // Energía: kWh de la impresión al precio del tramo del recibo donde está la casa.
  const energySettings = energyDraft ?? savedEnergy;
  const tariff = tariffFromBill(energySettings.recibo);
  const material: PrintMaterial = (PRINT_MATERIALS as readonly string[]).includes(materialType) ? (materialType as PrintMaterial) : 'PLA';
  const watts = wattsImprimiendo(energySettings.impresora, material);
  const kWhEstimado = kWhImpresion(watts.impresora, watts.ams, tUnitario);
  const usaMedido = kWhMedidos !== null && Number.isFinite(kWhMedidos) && kWhMedidos >= 0;
  // Los kWh medidos son de las mismas horas de arriba: por pieza, o de todas si es en lote.
  const kWhPorImpresion = usaMedido ? (kWhMedidos as number) : kWhEstimado;
  const energiaValida = Number.isFinite(kWhPorImpresion) && Number.isFinite(tariff.costoUnitario);
  const energia = costoEnergiaPieza(energiaValida ? kWhPorImpresion * printRuns : 0, energySettings.recibo.consumoMensualCasa, tariff);
  const costoLuz = Number.isFinite(energia.costo) ? energia.costo : 0;
  const costoProduccion = costoMaterialTotal + costoLuz;
  const costoReposicion = costoProduccion;
  const gananciaCalculada = costoProduccion * (mrg / 100);

  // Los accesorios ya traen su precio de venta: se suman tal cual, sin
  // reposición ni margen de impresión.
  const costoAccesorios = includedAccessories.reduce((sum, a) => sum + a.costo * a.cantidad, 0) * qty;
  const ventaAccesorios = includedAccessories.reduce((sum, a) => sum + accessoryUnitPrice(a) * a.cantidad, 0) * qty;
  const gananciaAccesorios = ventaAccesorios - costoAccesorios;

  const precioCalculado = costoProduccion + costoReposicion + gananciaCalculada + ventaAccesorios;
  const isTotalFixed = fixedTotal !== null;
  const isCustomPrice = isTotalFixed || customUnitPrice !== null;
  const precioVentaTotal = fixedTotal !== null
    ? fixedTotal
    : customUnitPrice !== null ? Math.round(customUnitPrice * qty) : precioCalculado;
  const precioVentaUnitario = precioVentaTotal / qty;

  // Con un precio puesto a mano los costos no cambian: lo que sube o baja es la ganancia.
  const ganancia = isCustomPrice
    ? precioVentaTotal - costoProduccion - costoReposicion - ventaAccesorios
    : gananciaCalculada;

  const updateTotalPrice = (value: string) => {
    // Pesos enteros: así "15.000" es 15000 y no 15. Vacío = precio calculado.
    const digits = value.replace(/\D/g, '');
    setPriceDraft(digits);
    if (batchMode && digits) {
      setFixedTotal(Number(digits));
      setCustomUnitPrice(null);
      return;
    }
    setFixedTotal(null);
    setCustomUnitPrice(digits ? Number(digits) / qty : null);
  };

  const toggleBatchMode = (batch: boolean) => {
    setBatchMode(batch);
    // Un precio puesto a mano se conserva tal cual al cambiar de modo.
    if (batch && customUnitPrice !== null) {
      setFixedTotal(Math.round(precioVentaTotal));
      setCustomUnitPrice(null);
    } else if (!batch && fixedTotal !== null) {
      setCustomUnitPrice(fixedTotal / qty);
      setFixedTotal(null);
    }
  };

  const resetPrice = () => {
    setCustomUnitPrice(null);
    setFixedTotal(null);
  };

  const addFilament = () => {
    setFilaments([...filamentLines, { id: createLocalId(), weight: 0, pricePerKg: 56000 }]);
  };

  const removeFilament = (id: string) => {
    if (filaments.length > 1) {
      setFilaments(filamentLines.filter(f => f.id !== id));
    } else {
      alert('Debes mantener al menos un filamento para realizar el cálculo.');
    }
  };

  const updateFilament = (id: string, changes: Partial<FilamentLine>) => {
    setFilaments(filamentLines.map(f => f.id === id ? { ...f, ...changes } : f));
  };

  const selectFilament = (id: string, filamentId: string) => {
    const saved = savedFilaments.find(f => f.id === filamentId);
    updateFilament(id, saved ? { filamentId: saved.id, pricePerKg: saved.precioKg } : { filamentId: undefined });
  };

  const toggleAccessory = ({ id, nombre, costo, precioVenta }: Omit<AccessoryLine, 'cantidad'>, included: boolean) => {
    const others = accessoryLines.filter(a => a.id !== id);
    setAccessories(included ? [...others, { id, nombre, costo, precioVenta, cantidad: 1 }] : others);
  };

  const updateAccessoryQuantity = (id: string, cantidad: number) => {
    setAccessories(accessoryLines.map(a => a.id === id ? { ...a, cantidad: Math.max(0, cantidad) } : a));
  };

  const handleSaveToCart = () => {
    if (!nombre.trim()) {
      alert('Por favor, asigna un "Nombre de la Pieza" antes de añadir a la factura.');
      return;
    }

    const newQuote: QuoteItem = {
      id: editingQuoteId || createLocalId(),
      nombre,
      materialType,
      materialColor,
      cantidad: qty,
      precioUnitario: precioVentaUnitario,
      precioTotal: precioVentaTotal,
      filaments: filamentLines,
      accessories: includedAccessories,
      time,
      power: watts.impresora + watts.ams,
      powerPrice: energia.precioKWh,
      kWhMedidos: usaMedido ? kWhMedidos : null,
      kWhEnergia: energia.kWh,
      margin,
      pesoTotalAcumulado,
      costoMaterialTotal,
      costoLuz,
      costoProduccion,
      costoReposicion,
      ganancia,
      customUnitPrice: isTotalFixed ? precioVentaTotal / qty : customUnitPrice,
      batchMode,
    };

    if (editingQuoteId) {
      setQuoteCart(quoteCart.map(item => item.id === editingQuoteId ? newQuote : item));
      setEditingQuoteId(null);
    } else {
      setQuoteCart([...quoteCart, newQuote]);
    }

    setNombre('');
    setQuantity(1);
    // Para no cobrarle por error los mismos accesorios a la siguiente pieza.
    setAccessories([]);
    setBatchMode(false);
    setKWhMedidos(null);
    resetPrice();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleEditQuote = (item: QuoteItem) => {
    setNombre(item.nombre);
    setMaterialType(item.materialType || 'PLA');
    setMaterialColor(item.materialColor || '');
    setQuantity(item.cantidad);
    setFilaments([...item.filaments]);
    setAccessories([...item.accessories]);
    setTime(item.time);
    setKWhMedidos(item.kWhMedidos ?? null);
    setMargin(item.margin);
    const batch = item.batchMode === true;
    setBatchMode(batch);
    if (batch && item.customUnitPrice !== null) {
      setFixedTotal(Math.round(item.customUnitPrice * item.cantidad));
      setCustomUnitPrice(null);
    } else {
      setCustomUnitPrice(item.customUnitPrice);
      setFixedTotal(null);
    }
    setEditingQuoteId(item.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteQuote = (id: string) => {
    setQuoteCart(quoteCart.filter(item => item.id !== id));
    if (editingQuoteId === id) {
      setEditingQuoteId(null);
      setNombre('');
      setQuantity(1);
      setAccessories([]);
      setBatchMode(false);
      setKWhMedidos(null);
      resetPrice();
    }
  };

  const saveEnergySettings = async () => {
    if (!energyDraft) return;
    setEnergySaving(true);
    setEnergyError(null);
    setEnergyMessage(null);
    try {
      await energySettingsService.save(energyDraft);
      setEnergyDraft(null);
      setEnergyMessage('Datos del recibo guardados.');
    } catch (err) {
      setEnergyError(firestoreErrorMessage(err, 'No se pudieron guardar los datos del recibo.'));
    } finally {
      setEnergySaving(false);
    }
  };

  const handlePrint = (type: DocumentType) => {
    if (quoteCart.length === 0) {
      alert('Debes añadir al menos una pieza a la lista antes de generar el documento.');
      return;
    }
    // window.print() captura la página de inmediato: el documento elegido
    // tiene que estar pintado antes de llamarlo.
    flushSync(() => setDocumentType(type));

    const originalTitle = document.title;
    const safeClientName = clientName.trim() || 'Cliente';
    document.title = `${DOCUMENT_TEXTS[type].title} - ${safeClientName}`;
    
    window.print();
    
    // Restaurar el título original después de imprimir
    setTimeout(() => {
      document.title = originalTitle;
    }, 500);
  };

  const cartSubtotal = quoteCart.reduce((sum, item) => {
    if (item.id === editingQuoteId) {
      return sum + precioVentaTotal;
    }
    return sum + item.precioTotal;
  }, 0);
  const finalShipping = isFreeShipping ? 0 : (shippingCost || 0);
  const cartTotal = cartSubtotal + finalShipping;

  const documentTexts = DOCUMENT_TEXTS[documentType];

  return (
    <div className="min-h-screen print:min-h-0 bg-slate-50 dark:bg-gray-950 text-slate-900 dark:text-gray-100 py-8 px-4 flex justify-center items-start print:p-0 print:bg-white print:block">
      {/* 
        ====================================================
        VISTA DE INTERFAZ WEB (OCULTA AL IMPRIMIR)
        ====================================================
      */}
      <div className="w-full max-w-7xl bg-white dark:bg-gray-900 rounded-2xl shadow-xl border border-slate-200 dark:border-gray-800 overflow-hidden print:hidden">
        
        <header className="bg-gradient-to-br from-blue-900 to-blue-600 dark:from-indigo-950 dark:to-indigo-800 text-white p-8 text-center">
          <div className="flex justify-between items-center mb-4 max-w-full mx-auto">
            <Link href="/admin" className="text-blue-200 hover:text-white transition-colors text-sm flex items-center gap-2">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
              Volver a Admin
            </Link>
          </div>
          <h1 className="text-3xl font-bold mb-2">MiraiShop - Cotizaciones y Facturas</h1>
          <p className="text-blue-200 text-sm">Calcula el precio de tus piezas y genera el documento para tu cliente.</p>
        </header>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 p-8">
          
          {/* Columna Izquierda: Formulario */} 
          <section className="xl:col-span-7">
            
            {/* Datos de la Factura y Cliente */}
            <div className="bg-slate-50 dark:bg-gray-800/50 p-6 rounded-2xl border border-slate-200 dark:border-gray-700 mb-8">
              <h3 className="text-lg font-bold text-slate-800 dark:text-slate-200 mb-4 flex items-center gap-2">
                📄 Datos del Documento y Cliente
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-500 dark:text-gray-400 mb-1">Nombre del Cliente</label>
                  <input type="text" value={clientName} onChange={e => setClientName(e.target.value)} placeholder="Opcional" className="w-full p-2.5 border border-slate-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-900 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-gray-400 mb-1">Correo Electrónico</label>
                  <input type="email" value={clientEmail} onChange={e => setClientEmail(e.target.value)} placeholder="Opcional" className="w-full p-2.5 border border-slate-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-900 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 dark:text-gray-400 mb-1">Teléfono</label>
                  <input type="text" value={clientPhone} onChange={e => setClientPhone(e.target.value)} placeholder="Opcional" className="w-full p-2.5 border border-slate-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-900 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-500 dark:text-gray-400 mb-1">Dirección de Entrega</label>
                  <input type="text" value={clientAddress} onChange={e => setClientAddress(e.target.value)} placeholder="Opcional" className="w-full p-2.5 border border-slate-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-900 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-200 dark:border-gray-700 mt-2">
                <div className="flex items-center gap-2 mt-4">
                  <input type="checkbox" id="freeShipping" checked={isFreeShipping} onChange={e => setIsFreeShipping(e.target.checked)} className="w-5 h-5 text-blue-600 rounded focus:ring-blue-500" />
                  <label htmlFor="freeShipping" className="text-sm font-semibold text-slate-700 dark:text-gray-300 cursor-pointer">Envío Gratis / Entregado en persona</label>
                </div>
                {!isFreeShipping && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 dark:text-gray-400 mb-1">Costo de Envío (COP)</label>
                    <input type="number" value={Number.isNaN(shippingCost) ? '' : shippingCost} onChange={e => setShippingCost(parseFloat(e.target.value))} min="0" className="w-full p-2.5 border border-slate-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-900 text-sm outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                )}
              </div>
            </div>

            <h2 className="text-2xl font-semibold mb-6 flex items-center gap-2 text-slate-800 dark:text-slate-200">
              {editingQuoteId ? '✏️ Editando Pieza' : '📝 Agregar Nueva Pieza'}
            </h2>

            <div className="bg-blue-50 dark:bg-blue-900/10 p-6 rounded-2xl border-2 border-blue-200 dark:border-blue-800/50 mb-8">
              <label className="block text-sm font-semibold text-blue-700 dark:text-blue-400 mb-2">🏷️ Nombre de la Pieza / Producto *</label>
              <input 
                type="text" 
                value={nombre} 
                onChange={e => setNombre(e.target.value)} 
                placeholder="Ej: Soporte de audífonos personalizado"
                className="w-full p-3 border border-blue-300 dark:border-blue-700 rounded-xl font-semibold bg-white dark:bg-gray-900 text-base outline-none focus:ring-4 focus:ring-blue-500/20 transition-all"
              />
            </div>

            {suppliesError && (
              <div role="alert" className="mb-6 p-4 bg-red-100/50 dark:bg-red-900/30 border border-red-500/50 rounded-xl text-red-600 dark:text-red-400 text-sm font-medium">
                {suppliesError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-4">
              <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-200">🧵 Filamentos Utilizados (Costo base)</h3>
              <button type="button" onClick={() => setManagerTab('filamentos')} className="text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                Mis filamentos ({savedFilaments.length})
              </button>
            </div>
            <div className="mb-6 space-y-3">
              {filamentLines.map((fil) => (
                <div key={fil.id} className="grid grid-cols-[1fr_1.2fr_auto] gap-3 items-end bg-slate-100 dark:bg-gray-800 p-4 rounded-xl border border-slate-200 dark:border-gray-700">
                  <div className="flex flex-col gap-1.5 col-span-3">
                    <label htmlFor={`filamento-${fil.id}`} className="text-xs font-semibold text-slate-500 dark:text-gray-400 uppercase">Filamento</label>
                    <FilamentPicker
                      id={`filamento-${fil.id}`}
                      filaments={savedFilaments}
                      value={fil.filamentId}
                      onChange={filamentId => selectFilament(fil.id, filamentId)}
                      formatPrice={formatCOP}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-slate-500 dark:text-gray-400 uppercase">{batchMode ? 'Gramos (todas las piezas)' : 'Gramos'}</label>
                    <input
                      type="number" value={Number.isNaN(fil.weight) ? '' : fil.weight} onChange={e => updateFilament(fil.id, { weight: parseFloat(e.target.value) })}
                      min="0" step="any"
                      className="w-full p-2 border border-slate-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-slate-500 dark:text-gray-400 uppercase">Precio Rollo KG</label>
                    <input 
                      type="number" value={Number.isNaN(fil.pricePerKg) ? '' : fil.pricePerKg} onChange={e => updateFilament(fil.id, { pricePerKg: parseFloat(e.target.value), filamentId: undefined })}
                      min="0"
                      className="w-full p-2 border border-slate-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                  <button onClick={() => removeFilament(fil.id)} className="p-2 text-red-500 hover:text-red-700 hover:scale-110 transition-transform" title="Eliminar filamento">
                    🗑️
                  </button>
                </div>
              ))}
            </div>

            <button onClick={addFilament} className="w-full py-3 mb-8 bg-slate-50 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-gray-600 rounded-xl text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors flex justify-center items-center gap-2">
              ➕ Añadir mezcla de filamento a esta pieza
            </button>

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-4">
              <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-200">⚡ Energía</h3>
              <button type="button" onClick={() => setShowEnergySettings(v => !v)} aria-expanded={showEnergySettings} className="text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                {showEnergySettings ? 'Ocultar datos del recibo' : 'Datos del recibo'}{energyDraft ? ' (sin guardar)' : ''}
              </button>
            </div>
            {energyLoadError && (
              <div role="alert" className="mb-4 p-3 bg-red-100/50 dark:bg-red-900/30 border border-red-500/50 rounded-xl text-red-600 dark:text-red-400 text-sm font-medium">{energyLoadError}</div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-4">
              <div>
                <label htmlFor="energia-material" className="block text-sm font-medium text-slate-600 dark:text-gray-400 mb-2">Material</label>
                <select id="energia-material" value={material} onChange={e => setMaterialType(e.target.value)} className="w-full p-3 border border-slate-200 dark:border-gray-700 rounded-xl bg-slate-50 dark:bg-gray-800 focus:ring-2 focus:ring-blue-500 outline-none">
                  {PRINT_MATERIALS.map(m => (
                    <option key={m} value={m}>
                      {m} — {energySettings.impresora.wattsPorMaterial[m]} W{energySettings.impresora.estimados.includes(m) ? ' (estimado)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="energia-horas" className="block text-sm font-medium text-slate-600 dark:text-gray-400 mb-2">{batchMode ? 'Horas de impresión (todas las piezas)' : 'Horas de impresión'}</label>
                <input id="energia-horas" type="number" value={Number.isNaN(time) ? '' : time} onChange={e => setTime(parseFloat(e.target.value))} min="0" step="any" className="w-full p-3 border border-slate-200 dark:border-gray-700 rounded-xl bg-slate-50 dark:bg-gray-800 focus:ring-2 focus:ring-blue-500 outline-none" />
              </div>
              <div>
                <label htmlFor="energia-medidos" className="block text-sm font-medium text-slate-600 dark:text-gray-400 mb-2">kWh medidos (opcional)</label>
                <input
                  id="energia-medidos"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Con enchufe medidor"
                  value={kWhMedidos === null || Number.isNaN(kWhMedidos) ? '' : kWhMedidos}
                  onChange={e => setKWhMedidos(e.target.value === '' ? null : parseFloat(e.target.value))}
                  className="w-full p-3 border border-slate-200 dark:border-gray-700 rounded-xl bg-slate-50 dark:bg-gray-800 focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 p-4 rounded-xl bg-yellow-50 dark:bg-yellow-900/10 border border-yellow-200 dark:border-yellow-800/40 text-sm">
              <div>
                <span className="block text-xs font-semibold text-slate-500 dark:text-gray-400 uppercase">kWh{printRuns > 1 ? ` (${printRuns} piezas)` : ''}</span>
                <span className="font-black text-slate-900 dark:text-white">{energia.kWh.toLocaleString('es-CO', { maximumFractionDigits: 3 })}</span>
                <span className="block text-[11px] text-slate-400">{usaMedido ? 'Medidos' : `Estimado: ${(watts.impresora + watts.ams).toLocaleString('es-CO')} W`}</span>
              </div>
              <div>
                <span className="block text-xs font-semibold text-slate-500 dark:text-gray-400 uppercase">Precio por kWh</span>
                <span className="font-black text-slate-900 dark:text-white">{formatCOP(energia.precioKWh)}</span>
              </div>
              <div>
                <span className="block text-xs font-semibold text-slate-500 dark:text-gray-400 uppercase">Tramo</span>
                <span className="font-bold text-slate-900 dark:text-white">{energia.tramo.etiqueta}</span>
                <span className="block text-[11px] text-slate-400">Casa en {energySettings.recibo.consumoMensualCasa.toLocaleString('es-CO')} kWh</span>
              </div>
              <div>
                <span className="block text-xs font-semibold text-slate-500 dark:text-gray-400 uppercase">Costo energía</span>
                <span className="font-black text-slate-900 dark:text-white">{formatCOP(costoLuz)}</span>
              </div>
            </div>
            {showEnergySettings && (
              <div className="mb-8">
                <EnergySettingsPanel
                  settings={energySettings}
                  onChange={(next) => { setEnergyDraft(next); setEnergyMessage(null); }}
                  onSave={saveEnergySettings}
                  onDiscard={() => { setEnergyDraft(null); setEnergyError(null); }}
                  dirty={energyDraft !== null}
                  saving={energySaving}
                  error={energyError}
                  message={energyMessage}
                  formatCOP={formatCOP}
                />
              </div>
            )}

            <h3 className="text-lg font-semibold mb-4 mt-8 text-slate-800 dark:text-slate-200">⚙️ Parámetros Generales de Impresión</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-8">
              <div>
                <label className="block text-sm font-medium text-slate-600 dark:text-gray-400 mb-2">Margen Ganancia (%)</label>
                <input type="number" value={Number.isNaN(margin) ? '' : margin} onChange={e => { setMargin(parseFloat(e.target.value)); resetPrice(); }} min="0" className="w-full p-3 border border-slate-200 dark:border-gray-700 rounded-xl bg-slate-50 dark:bg-gray-800 focus:ring-2 focus:ring-blue-500 outline-none" />
                {isCustomPrice && (
                  <p className="text-xs text-slate-500 dark:text-gray-400 mt-1.5">No se aplica porque modificaste el valor total. Si cambias el margen, vuelve el precio calculado.</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-4">
              <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-200">🔑 Accesorios (Opcional)</h3>
              <button type="button" onClick={() => setManagerTab('accesorios')} className="text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                Mis accesorios ({savedAccessories.length})
              </button>
            </div>
            {accessoryOptions.length === 0 ? (
              <button type="button" onClick={() => setManagerTab('accesorios')} className="w-full py-3 px-4 mb-8 bg-slate-50 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-gray-600 rounded-xl text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors">
                ➕ Guarda tu primer accesorio (tag NFC, aro de llavero…)
              </button>
            ) : (
              <ul className="mb-8 space-y-2 max-h-96 overflow-y-auto">
                {accessoryOptions.map(option => {
                  const line = accessoryLines.find(a => a.id === option.id);
                  const isSaved = savedAccessories.some(a => a.id === option.id);

                  return (
                    <li key={option.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 min-h-16 px-4 py-2 rounded-xl border transition-colors ${line ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-300 dark:border-blue-700' : 'bg-slate-100 dark:bg-gray-800 border-slate-200 dark:border-gray-700'}`}>
                      <label className="flex flex-1 basis-40 items-center gap-3 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!line}
                          onChange={e => toggleAccessory(option, e.target.checked)}
                          className="w-5 h-5 flex-shrink-0 text-blue-600 rounded focus:ring-blue-500"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200 break-words">{option.nombre}</span>
                          <span className="block text-xs text-slate-500 dark:text-gray-400">
                            {formatCOP(accessoryUnitPrice(option))} c/u
                            {option.precioVenta === null ? ' (al costo)' : ` · te costó ${formatCOP(option.costo)} c/u`}
                            {!isSaved && ' · ya no está guardado'}
                          </span>
                        </span>
                      </label>
                      {line && (
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-gray-400">
                          Unidades en cada pieza
                          <input
                            type="number"
                            value={Number.isNaN(line.cantidad) ? '' : line.cantidad}
                            onChange={e => updateAccessoryQuantity(option.id, parseInt(e.target.value))}
                            min="0"
                            className="w-20 p-2 border border-slate-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm text-center text-slate-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 outline-none"
                          />
                        </label>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="flex flex-col sm:flex-row items-start gap-4 bg-emerald-50 dark:bg-emerald-900/20 p-5 rounded-2xl border border-emerald-200 dark:border-emerald-800/50">
              <div className="w-full sm:w-1/3">
                <label className="block text-sm font-bold text-emerald-700 dark:text-emerald-400 mb-2">Cantidad Piezas</label>
                <input type="number" value={Number.isNaN(quantity) ? '' : quantity} onChange={e => setQuantity(parseInt(e.target.value))} min="1" className="w-full p-3 border-2 border-emerald-400 rounded-xl font-bold text-center bg-white dark:bg-gray-900 outline-none focus:ring-4 focus:ring-emerald-500/20" />
              </div>
              <div className="w-full sm:w-2/3">
                <label htmlFor="valor-total" className="block text-sm font-bold text-emerald-700 dark:text-emerald-400 mb-2">Valor Total (puedes modificarlo)</label>
                <div className="flex items-center gap-2 px-4 border-2 border-emerald-400 rounded-xl bg-white dark:bg-gray-900 focus-within:ring-4 focus-within:ring-emerald-500/20">
                  <span aria-hidden="true" className="text-2xl font-black text-emerald-600 dark:text-emerald-400">$</span>
                  <input
                    id="valor-total"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={12}
                    value={priceDraft ?? Math.round(precioVentaTotal).toLocaleString('es-CO')}
                    onFocus={() => setPriceDraft(String(Math.round(precioVentaTotal)))}
                    onChange={e => updateTotalPrice(e.target.value)}
                    onBlur={() => setPriceDraft(null)}
                    className="w-full min-w-0 py-2 bg-transparent text-right text-2xl font-black text-emerald-600 dark:text-emerald-400 outline-none"
                  />
                </div>
                <label className="flex items-start gap-2 mt-3 text-sm font-semibold text-emerald-700 dark:text-emerald-400 cursor-pointer select-none w-fit">
                  <input
                    type="checkbox"
                    checked={batchMode}
                    onChange={e => toggleBatchMode(e.target.checked)}
                    className="w-4 h-4 mt-0.5 shrink-0 accent-emerald-600 cursor-pointer"
                  />
                  🖨️ Imprimí todas las piezas juntas (los gramos y horas son del total)
                </label>
                {(qty > 1 || batchMode) && (
                  <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
                    {formatCOP(precioVentaUnitario)} por pieza.{' '}
                    {batchMode
                      ? 'La cantidad solo reparte el total entre las piezas: el filamento y las horas no se multiplican.'
                      : 'Los gramos y horas son de una pieza: se multiplican por la cantidad.'}
                  </p>
                )}
                {isCustomPrice && (
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mt-2 text-xs">
                    <span className="text-slate-500 dark:text-gray-400">Precio calculado: {formatCOP(precioCalculado)}</span>
                    <button type="button" onClick={() => resetPrice()} className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                      Volver al precio calculado
                    </button>
                  </div>
                )}
              </div>
            </div>

            <button 
              onClick={handleSaveToCart} 
              className={`w-full mt-6 py-4 font-bold rounded-xl shadow-lg transition-all active:scale-[0.98] text-white flex justify-center items-center gap-2 ${editingQuoteId ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-500/20' : 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/20'}`}
            >
              {editingQuoteId ? '✅ Actualizar Pieza en Factura' : '🛒 Añadir Pieza a la Factura'}
            </button>
          </section>

          {/* Columna Derecha: Vista previa e Historial */}
          <section className="xl:col-span-5 flex flex-col gap-6">
            
            {/* Desglose del Precio (Previsualización) */}
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-slate-200 dark:border-gray-700 p-6 shadow-sm flex flex-col">
              <h2 className="text-xl font-bold mb-4 text-slate-800 dark:text-white flex items-center gap-2">
                📊 Desglose del Precio
              </h2>

              <div className="flex items-center justify-between bg-blue-50 dark:bg-blue-900/20 p-3 rounded-lg mb-6 border border-blue-100 dark:border-blue-800/50">
                <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 text-sm font-semibold">
                  <span className="text-base">ℹ️</span>
                  <span>Peso total acumulado de material:</span>
                </div>
                <span className="font-bold text-slate-900 dark:text-white">{pesoTotalAcumulado.toFixed(1)} gramos</span>
              </div>

              <div className="space-y-3">
                {/* Costo Material Usado */}
                <div className="flex justify-between items-center bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-xl p-4 border-l-4 border-l-blue-500 shadow-sm">
                  <div>
                    <h4 className="text-slate-700 dark:text-slate-300 font-semibold text-sm">Costo Material Usado</h4>
                    <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">Valor exacto de los gramos fundidos</p>
                  </div>
                  <span className="text-lg font-black text-slate-900 dark:text-white">{formatCOP(costoMaterialTotal)}</span>
                </div>

                {/* Costo de Energía */}
                <div className="flex justify-between items-center bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-xl p-4 border-l-4 border-l-blue-500 shadow-sm">
                  <div>
                    <h4 className="text-slate-700 dark:text-slate-300 font-semibold text-sm">Costo de Energía</h4>
                    <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                      {energia.kWh.toLocaleString('es-CO', { maximumFractionDigits: 3 })} kWh × {formatCOP(energia.precioKWh)} ({energia.tramo.etiqueta})
                    </p>
                  </div>
                  <span className="text-lg font-black text-slate-900 dark:text-white">{formatCOP(costoLuz)}</span>
                </div>

                {/* Costo Base de Producción */}
                <div className="flex justify-between items-center bg-slate-50 dark:bg-gray-800/50 border border-slate-200 dark:border-gray-700 rounded-xl p-4 border-l-4 border-l-slate-300 dark:border-l-gray-600 shadow-sm">
                  <div>
                    <h4 className="text-slate-700 dark:text-slate-300 font-semibold text-sm">Costo Base de Producción</h4>
                  </div>
                  <span className="text-lg font-black text-slate-900 dark:text-white">{formatCOP(costoProduccion)}</span>
                </div>

                {/* Fondo de Reposición */}
                <div className="flex justify-between items-center bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800/50 rounded-xl p-4 border-l-4 border-l-amber-500 shadow-sm">
                  <div>
                    <h4 className="text-amber-700 dark:text-amber-500 font-semibold text-sm">Fondo de Reposición</h4>
                    <p className="text-xs text-amber-600/70 dark:text-amber-500/70 mt-0.5">Costo base de producción multiplicado por 2</p>
                  </div>
                  <span className="text-lg font-black text-amber-700 dark:text-amber-500">{formatCOP(costoReposicion)}</span>
                </div>

                {/* Ganancia Neta */}
                <div className="flex justify-between items-center bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-xl p-4 border-l-4 border-l-slate-300 dark:border-l-gray-600 shadow-sm">
                  <div>
                    <h4 className="text-slate-700 dark:text-slate-300 font-semibold text-sm">Ganancia Neta</h4>
                    <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                      {isCustomPrice ? 'Ajustada al valor total que pusiste' : 'Aplicada sobre el costo base de producción'}
                    </p>
                    {ganancia < 0 && (
                      <p role="alert" className="text-xs font-semibold text-red-600 dark:text-red-400 mt-1">
                        Este valor no alcanza a cubrir {includedAccessories.length > 0 ? 'la producción, la reposición y los accesorios' : 'la producción y la reposición'}.
                      </p>
                    )}
                  </div>
                  <span className={`text-lg font-black whitespace-nowrap ${ganancia < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white'}`}>{formatCOP(ganancia)}</span>
                </div>

                {/* Accesorios */}
                {includedAccessories.length > 0 && (
                  <div className="bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-xl p-4 border-l-4 border-l-emerald-500 shadow-sm">
                    <div className="flex justify-between items-center gap-4">
                      <h4 className="text-slate-700 dark:text-slate-300 font-semibold text-sm">Accesorios</h4>
                      <span className="text-lg font-black text-slate-900 dark:text-white whitespace-nowrap">{formatCOP(ventaAccesorios)}</span>
                    </div>
                    <ul className="mt-3 space-y-3 text-xs text-slate-500 dark:text-gray-400">
                      {includedAccessories.map(a => {
                        const unidades = a.cantidad * qty;
                        const precioUnidad = accessoryUnitPrice(a);

                        return (
                          <li key={a.id} className="space-y-1">
                            <p className="font-semibold text-slate-700 dark:text-slate-300 break-words">
                              {a.nombre}: {unidades} {unidades === 1 ? 'unidad' : 'unidades'}
                              {qty > 1 && <span className="font-normal text-slate-500 dark:text-gray-400"> ({a.cantidad} por pieza × {qty} piezas)</span>}
                            </p>
                            <p className="flex justify-between gap-4">
                              <span>Costo: {unidades} × {formatCOP(a.costo)}</span>
                              <span>{formatCOP(unidades * a.costo)}</span>
                            </p>
                            <p className="flex justify-between gap-4">
                              <span>Venta: {unidades} × {formatCOP(precioUnidad)}</span>
                              <span>{formatCOP(unidades * precioUnidad)}</span>
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                    <dl className="mt-3 pt-3 border-t border-slate-100 dark:border-gray-700 space-y-1 text-xs text-slate-500 dark:text-gray-400">
                      <div className="flex justify-between gap-4">
                        <dt>Costo total de los accesorios</dt>
                        <dd className="font-semibold">{formatCOP(costoAccesorios)}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt>Ganancia en accesorios</dt>
                        <dd className={`font-semibold ${gananciaAccesorios < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{formatCOP(gananciaAccesorios)}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt>Ganancia total con la impresión</dt>
                        <dd className="font-semibold">{formatCOP(ganancia + gananciaAccesorios)}</dd>
                      </div>
                    </dl>
                  </div>
                )}

                {/* Total de Venta */}
                <div className="flex justify-between items-center bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-200 dark:border-indigo-800/50 rounded-xl p-4 border-l-4 border-l-indigo-500 shadow-sm mt-4">
                  <div>
                    <h4 className="text-indigo-800 dark:text-indigo-400 font-bold text-sm">Precio Final de la Pieza</h4>
                    <p className="text-xs text-indigo-600/70 dark:text-indigo-400/70 mt-0.5">{isCustomPrice ? 'Valor modificado por ti' : includedAccessories.length > 0 ? 'Suma de producción, reposición, ganancia y accesorios' : 'Suma de producción, reposición y ganancia'}</p>
                  </div>
                  <span className="text-2xl font-black text-indigo-700 dark:text-indigo-400">{formatCOP(precioVentaTotal)}</span>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-slate-200 dark:border-gray-700 p-6 shadow-sm flex flex-col">
              <h2 className="text-xl font-bold mb-4 text-slate-800 dark:text-white flex items-center gap-2">
                📋 Factura en Progreso ({quoteCart.length})
              </h2>

              {quoteCart.length === 0 ? (
                <div className="text-center py-12 px-4 border-2 border-dashed border-slate-200 dark:border-gray-700 rounded-xl">
                  <span className="text-4xl block mb-3 opacity-50">🛒</span>
                  <p className="text-slate-500 dark:text-gray-400 font-medium">No hay piezas en la factura.</p>
                </div>
              ) : (
                <div className="flex flex-col h-full">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-gray-700 text-xs text-slate-500 dark:text-gray-400 uppercase tracking-wider">
                          <th className="py-2 pr-2 font-semibold">Desc.</th>
                          <th className="py-2 px-2 font-semibold text-center">Cant.</th>
                          <th className="py-2 pl-2 font-semibold text-right">Total</th>
                          <th className="py-2 pl-2"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-gray-800/50">
                        {quoteCart.map(item => {
                          const isEditing = item.id === editingQuoteId;
                          const currentTotal = isEditing ? precioVentaTotal : item.precioTotal;
                          const currentQty = isEditing ? qty : item.cantidad;
                          const currentName = isEditing ? (nombre || 'Pieza sin nombre') : item.nombre;
                          const currentAccessories = isEditing ? includedAccessories : item.accessories;

                          return (
                            <tr key={item.id} className="text-slate-700 dark:text-gray-300">
                              <td className="py-3 pr-2">
                                <span className="font-bold block text-slate-900 dark:text-white text-sm">{currentName}</span>
                                {currentAccessories.length > 0 && (
                                  <span className="block text-xs text-slate-500 dark:text-gray-400 mt-0.5">
                                    Incluye {currentAccessories.map(a => `${a.nombre} × ${a.cantidad * currentQty}`).join(', ')}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-2 text-center text-sm">{currentQty}</td>
                              <td className="py-3 pl-2 text-right font-bold text-slate-900 dark:text-white text-sm">{formatCOP(currentTotal)}</td>
                              <td className="py-3 pl-2 text-right">
                                <div className="flex justify-end gap-1">
                                  <button onClick={() => handleEditQuote(item)} className="p-1 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded" title="Editar">✏️</button>
                                  <button onClick={() => handleDeleteQuote(item.id)} className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded" title="Eliminar">❌</button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-auto pt-6">
                    <div className="bg-slate-50 dark:bg-gray-800/80 p-4 rounded-xl flex flex-col gap-2 border border-slate-200 dark:border-gray-700">
                      <div className="flex justify-between text-sm text-slate-600 dark:text-gray-400">
                        <span>Subtotal Piezas:</span>
                        <span className="font-semibold">{formatCOP(cartSubtotal)}</span>
                      </div>
                      <div className="flex justify-between text-sm text-slate-600 dark:text-gray-400 pb-2 border-b border-slate-200 dark:border-gray-700">
                        <span>Costo de Envío:</span>
                        <span className="font-semibold">{isFreeShipping ? 'Gratis' : formatCOP(shippingCost || 0)}</span>
                      </div>
                      <div className="flex justify-between items-center mt-2">
                        <span className="text-base font-bold text-slate-800 dark:text-gray-200">TOTAL FACTURA:</span>
                        <span className="text-xl font-black text-indigo-600 dark:text-indigo-400">{formatCOP(cartTotal)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handlePrint('cotizacion')}
                disabled={quoteCart.length === 0}
                className="w-full py-4 px-3 border-2 border-indigo-600 dark:border-indigo-400 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 disabled:border-slate-300 disabled:text-slate-400 dark:disabled:border-slate-700 dark:disabled:text-slate-500 disabled:bg-transparent disabled:cursor-not-allowed font-bold rounded-xl transition-all active:scale-[0.98] flex justify-center items-center gap-2"
              >
                <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
                Imprimir Cotización
              </button>
              <button
                type="button"
                onClick={() => handlePrint('factura')}
                disabled={quoteCart.length === 0}
                className="w-full py-4 px-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed text-white font-bold rounded-xl shadow-lg shadow-indigo-600/20 transition-all active:scale-[0.98] flex justify-center items-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"></path></svg>
                Imprimir Factura
              </button>
            </div>
          </section>
        </div>
      </div>

      {managerTab && (
        <SupplyManagerModal
          initialTab={managerTab}
          onClose={() => setManagerTab(null)}
          filaments={savedFilaments}
          accessories={savedAccessories}
          loadError={suppliesError}
        />
      )}

      {/*
        ====================================================
        VISTA DE IMPRESIÓN (COTIZACIÓN O FACTURA)
        Visible únicamente al hacer window.print()
        ====================================================
      */}
      <style type="text/css" media="print">
        {`
          @page { size: portrait; margin: 0mm; }
        `}
      </style>
      <div className="hidden print:block w-full max-w-[21cm] mx-auto bg-white text-slate-900 text-[13px] leading-relaxed print:py-12 print:px-8">
        {/* Header Corporate */}
        <header className="flex justify-between items-start mb-12 border-b border-slate-100 pb-8">
          <div className="flex flex-col">
            {/* Logo placeholder, points to /logo.png in the public folder */}
            <img src="/logo.png" alt="MiraiShop Logo" className="h-36 max-w-[300px] object-contain mb-1 -mt-4" onError={(e) => { e.currentTarget.style.display = 'none'; e.currentTarget.nextElementSibling?.classList.remove('hidden'); }} />
            <h1 className="hidden text-4xl font-black tracking-tight text-slate-900 mb-1">MiraiShop</h1>
          </div>
          <div className="text-right flex flex-col items-end mt-2">
            <h2 className="text-3xl font-light text-slate-300 mb-4 uppercase tracking-widest">{documentTexts.title}</h2>
            <div className="flex gap-4 text-right">
              <div>
                <p className="text-slate-400 font-semibold text-[10px] uppercase tracking-wider mb-1">Número</p>
                <p className="font-semibold">#{invoiceNumber}</p>
              </div>
              <div>
                <p className="text-slate-400 font-semibold text-[10px] uppercase tracking-wider mb-1">Fecha</p>
                <p className="font-semibold">{invoiceDate}</p>
              </div>
            </div>
          </div>
        </header>

        {/* Company and Client Info */}
        <div className="grid grid-cols-2 gap-12 mb-12">
          {/* MiraiShop Info */}
          <div>
            <p className="text-slate-500 font-bold text-xs uppercase tracking-widest mb-3">Emitido por</p>
            <p className="font-bold text-base text-slate-900 mb-1">MiraiShop</p>
            <p className="text-slate-600">miraishop47@gmail.com</p>
            <p className="text-slate-600">Cel: 301 699 6522</p>
            <p className="text-slate-600">Colombia</p>
          </div>
          
          {/* Client Info */}
          <div>
            <p className="text-slate-500 font-bold text-xs uppercase tracking-widest mb-3">{documentTexts.clientLabel}</p>
            <p className="font-bold text-base text-slate-900 mb-1">{clientName || 'Cliente No Registrado'}</p>
            {clientEmail && <p className="text-slate-600">{clientEmail}</p>}
            {clientPhone && <p className="text-slate-600">Tel: {clientPhone}</p>}
            {clientAddress && <p className="text-slate-600 mt-1 max-w-[250px]">{clientAddress}</p>}
          </div>
        </div>

        {/* Products Table */}
        <div className="mb-10">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-y border-slate-200">
                <th className="py-3 px-4 font-semibold text-slate-600 text-[11px] uppercase tracking-wider">Descripción del Servicio / Producto</th>
                <th className="py-3 px-4 font-semibold text-slate-600 text-[11px] uppercase tracking-wider text-center">Cant.</th>
                <th className="py-3 px-4 font-semibold text-slate-600 text-[11px] uppercase tracking-wider text-right">Vr. Unitario</th>
                <th className="py-3 px-4 font-semibold text-slate-600 text-[11px] uppercase tracking-wider text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {quoteCart.map((item, index) => {
                const isEditing = item.id === editingQuoteId;
                const currentTotal = isEditing ? precioVentaTotal : item.precioTotal;
                const currentQty = isEditing ? qty : item.cantidad;
                const currentUnit = isEditing ? precioVentaUnitario : item.precioUnitario;
                const currentName = isEditing ? (nombre || 'Pieza sin nombre') : item.nombre;

                return (
                  <tr key={index} className="align-top">
                    <td className="py-5 px-4">
                      <p className="font-bold text-slate-900 text-sm mb-1">{currentName}</p>
                    </td>
                    <td className="py-5 px-4 text-center font-medium text-slate-800">{currentQty}</td>
                    <td className="py-5 px-4 text-right text-slate-800">{formatCOP(currentUnit)}</td>
                    <td className="py-5 px-4 text-right font-bold text-slate-900">{formatCOP(currentTotal)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Financial Summary */}
        <div className="flex justify-end mb-16 break-inside-avoid">
          <div className="w-1/2">
            <div className="flex justify-between py-2 border-b border-slate-100 text-slate-600">
              <span>Subtotal</span>
              <span className="font-medium text-slate-800">{formatCOP(cartSubtotal)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100 text-slate-600">
              <span>Envío</span>
              <span className="font-medium text-slate-800">{isFreeShipping ? 'Gratis' : formatCOP(shippingCost || 0)}</span>
            </div>
            <div className="flex justify-between items-center py-4 mt-2 border-2 border-slate-900 text-slate-900 px-6 rounded-lg shadow-sm">
              <span className="font-bold text-base tracking-wide">{documentTexts.totalLabel}</span>
              <span className="text-3xl font-black">{formatCOP(cartTotal)}</span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <footer className="mt-20 pt-8 break-inside-avoid border-t border-slate-200 flex justify-between items-end text-slate-400">
          <div>
            <p className="font-bold text-slate-800 text-sm mb-1">¡Gracias por confiar en MiraiShop!</p>
            {documentTexts.note && <p className="text-xs text-slate-500">{documentTexts.note}</p>}
          </div>
          <div className="text-right text-xs">
            <p>Generado el {invoiceDate}</p>
          </div>
        </footer>

      </div>
    </div>
  );
}
