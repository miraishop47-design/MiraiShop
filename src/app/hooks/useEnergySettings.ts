'use client';

import { useEffect, useState } from 'react';
import { EnergySettings } from '../../domain/entities/EnergySettings';
import { energySettingsService } from '../../application/services/energySettingsService';
import { DEFAULT_ENERGY_SETTINGS } from '../../application/utils/energyCost';
import { firestoreErrorMessage } from '../../application/utils/firestoreErrors';

/**
 * Datos guardados de la impresora y del recibo, en tiempo real. Mientras no
 * haya nada guardado se usan los valores por defecto (A1 Combo, CENS estrato 1).
 */
export function useEnergySettings(enabled: boolean) {
  const [settings, setSettings] = useState<EnergySettings>(DEFAULT_ENERGY_SETTINGS);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    return energySettingsService.subscribe(
      (value) => {
        setSettings(value);
        setError(null);
      },
      (err) => {
        console.warn('[MiraiShop] No se pudieron cargar los datos del recibo:', err.message);
        setError(firestoreErrorMessage(err, 'No se pudieron cargar los datos del recibo. Se usan los valores por defecto.'));
      }
    );
  }, [enabled]);

  return { settings, error };
}
