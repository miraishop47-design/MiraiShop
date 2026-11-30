export interface Filament {
  id: string;
  nombre: string;
  /** Lo que cuesta el rollo, en COP por kilogramo. */
  precioKg: number;
  createdAt?: string;
}
