/** Objeto que se le agrega a una pieza impresa: tag NFC, aro de llavero, imán… */
export interface Accessory {
  id: string;
  nombre: string;
  /** Precio de compra por unidad (COP). */
  costo: number;
  /** Precio de venta por unidad (COP). Si es null, se cobra al costo. */
  precioVenta: number | null;
  createdAt?: string;
}
