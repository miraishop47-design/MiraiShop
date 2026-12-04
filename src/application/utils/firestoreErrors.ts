/** Mensaje entendible para el admin; el caso típico es no haber publicado las reglas. */
export function firestoreErrorMessage(error: unknown, fallback: string): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'permission-denied') {
    return 'Firebase no dio permiso. Publica el archivo firestore.rules actualizado en la consola de Firebase y recarga la página.';
  }
  // Los errores de Firebase traen código y vienen en inglés; los de validación, no.
  if (typeof code === 'string') return fallback;
  return error instanceof Error ? error.message : fallback;
}
