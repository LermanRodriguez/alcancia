// Registro en memoria de la última confirmación de identidad (contraseña o biometría).
// Las acciones sensibles (cambiar fecha límite, exportar o restaurar datos) la exigen.
const WINDOW_MS = 2 * 60_000;
let confirmedAt = 0;

export function markIdentityConfirmed(): void {
  confirmedAt = Date.now();
}

export function identityRecentlyConfirmed(): boolean {
  return Date.now() - confirmedAt < WINDOW_MS;
}

export function clearIdentity(): void {
  confirmedAt = 0;
}
