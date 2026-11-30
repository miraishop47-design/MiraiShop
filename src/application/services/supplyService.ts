import { FirebaseSupplyRepositoryImpl } from '../../infrastructure/firebase/FirebaseSupplyRepositoryImpl';
import { Accessory } from '../../domain/entities/Accessory';
import { Filament } from '../../domain/entities/Filament';

const toNumber = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const toDate = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

const filamentRepository = new FirebaseSupplyRepositoryImpl<Filament>('filamentos', (id, data) => ({
  id,
  nombre: typeof data.nombre === 'string' ? data.nombre : id,
  precioKg: toNumber(data.precioKg),
  createdAt: toDate(data.createdAt),
}));

const accessoryRepository = new FirebaseSupplyRepositoryImpl<Accessory>('accesorios', (id, data) => ({
  id,
  nombre: typeof data.nombre === 'string' ? data.nombre : id,
  costo: toNumber(data.costo),
  precioVenta: typeof data.precioVenta === 'number' ? data.precioVenta : null,
  createdAt: toDate(data.createdAt),
}));

/** Debe coincidir con validSupplyName() en firestore.rules. */
export const MAX_SUPPLY_NAME_LENGTH = 60;

type Named = { id: string; nombre: string };

export type FilamentInput = Pick<Filament, 'nombre' | 'precioKg'>;
export type AccessoryInput = Pick<Accessory, 'nombre' | 'costo' | 'precioVenta'>;

const byName = (a: Named, b: Named) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true });

/** Limpia el nombre y verifica que no lo use otro insumo (sin distinguir mayúsculas ni tildes). */
function validateName(rawName: string, existing: Named[], editingId: string | null): string {
  const nombre = rawName.trim().replace(/\s+/g, ' ');
  if (!nombre) {
    throw new Error('Escribe un nombre.');
  }
  if (nombre.length > MAX_SUPPLY_NAME_LENGTH) {
    throw new Error(`El nombre no puede tener más de ${MAX_SUPPLY_NAME_LENGTH} caracteres.`);
  }
  const duplicated = existing.some(
    (item) => item.id !== editingId && item.nombre.localeCompare(nombre, 'es', { sensitivity: 'base' }) === 0
  );
  if (duplicated) {
    throw new Error(`Ya tienes guardado "${nombre}".`);
  }
  return nombre;
}

function validatePrice(value: number, message: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(message);
  }
}

/** Lo que paga el cliente por unidad: el precio de venta o, si no tiene, el costo. */
export function accessoryUnitPrice(accessory: Pick<Accessory, 'costo' | 'precioVenta'>): number {
  return accessory.precioVenta ?? accessory.costo;
}

/** Mensaje entendible para el admin; el caso típico es no haber publicado las reglas. */
export function supplyErrorMessage(error: unknown, fallback: string): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'permission-denied') {
    return 'Firebase no dio permiso. Publica el archivo firestore.rules actualizado en la consola de Firebase y recarga la página.';
  }
  // Los errores de Firebase traen código y vienen en inglés; los de validación, no.
  if (typeof code === 'string') return fallback;
  return error instanceof Error ? error.message : fallback;
}

export const supplyService = {
  subscribeFilaments(callback: (items: Filament[]) => void, onError?: (error: Error) => void): () => void {
    return filamentRepository.subscribeToAll((items) => callback([...items].sort(byName)), onError);
  },

  subscribeAccessories(callback: (items: Accessory[]) => void, onError?: (error: Error) => void): () => void {
    return accessoryRepository.subscribeToAll((items) => callback([...items].sort(byName)), onError);
  },

  /** Crea el filamento o, si llega editingId, actualiza el existente. */
  async saveFilament(input: FilamentInput, existing: Filament[], editingId: string | null): Promise<void> {
    const nombre = validateName(input.nombre, existing, editingId);
    validatePrice(input.precioKg, 'Escribe cuánto cuesta el rollo por kilo.');

    const data: FilamentInput = { nombre, precioKg: input.precioKg };
    if (editingId) {
      await filamentRepository.update(editingId, data);
    } else {
      await filamentRepository.create({ ...data, createdAt: new Date().toISOString() });
    }
  },

  /** Crea el accesorio o, si llega editingId, actualiza el existente. */
  async saveAccessory(input: AccessoryInput, existing: Accessory[], editingId: string | null): Promise<void> {
    const nombre = validateName(input.nombre, existing, editingId);
    validatePrice(input.costo, 'Escribe a cuánto conseguiste cada unidad.');
    if (input.precioVenta !== null) {
      validatePrice(input.precioVenta, 'El precio de venta debe ser mayor que cero. Déjalo vacío para cobrarlo al costo.');
    }

    const data: AccessoryInput = { nombre, costo: input.costo, precioVenta: input.precioVenta };
    if (editingId) {
      await accessoryRepository.update(editingId, data);
    } else {
      await accessoryRepository.create({ ...data, createdAt: new Date().toISOString() });
    }
  },

  deleteFilament(id: string): Promise<void> {
    return filamentRepository.delete(id);
  },

  deleteAccessory(id: string): Promise<void> {
    return accessoryRepository.delete(id);
  },
};
