'use client';

import { useEffect, useState } from 'react';
import { Accessory } from '../../domain/entities/Accessory';
import { Filament } from '../../domain/entities/Filament';
import { supplyService } from '../../application/services/supplyService';
import { firestoreErrorMessage } from '../../application/utils/firestoreErrors';

/**
 * Filamentos y accesorios guardados, en tiempo real y ordenados por nombre.
 * Solo el superadmin puede leerlos (tienen los costos del negocio), por eso
 * no se suscribe hasta que `enabled` sea true.
 */
export function useSupplies(enabled: boolean) {
  const [filaments, setFilaments] = useState<Filament[]>([]);
  const [accessories, setAccessories] = useState<Accessory[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;

    const onError = (err: Error) => {
      console.warn('[MiraiShop] No se pudieron cargar los insumos de la calculadora:', err.message);
      setError(firestoreErrorMessage(err, 'No se pudieron cargar los filamentos y accesorios guardados.'));
    };

    const unsubscribeFilaments = supplyService.subscribeFilaments(setFilaments, onError);
    const unsubscribeAccessories = supplyService.subscribeAccessories(setAccessories, onError);
    return () => {
      unsubscribeFilaments();
      unsubscribeAccessories();
    };
  }, [enabled]);

  return { filaments, accessories, error };
}
