// Borradores en memoria para no perder lo que se estaba escribiendo cuando la app se bloquea sola.
// - Viven solo en memoria (nunca se escriben en disco): si el sistema cierra la app, se pierden.
// - Si el usuario vuelve a entrar en menos de 20 minutos, se restauran pantalla y formularios.
// - Pasados 20 minutos (o al cerrar sesión manualmente) se borran y la app vuelve al inicio.
import { useEffect, useState } from 'react';

export const DRAFT_TTL_MS = 20 * 60_000;

const store = new Map<string, unknown>();
let lockedAt: number | null = null;
let expireTimer = 0;
let lastUnlockRestored = false;

export function usePersistentState<T>(key: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() => {
    if (store.has(key)) return store.get(key) as T;
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  useEffect(() => {
    store.set(key, value);
  }, [key, value]);
  return [value, setValue] as const;
}

/** Fija un valor de estado antes de abrir una pantalla (p. ej. abrir "Ingresar" desde un widget). */
export function setDraft(key: string, value: unknown): void {
  store.set(key, value);
}

/** Borra los borradores cuyo nombre empieza por el prefijo (al cerrar o guardar un formulario). */
export function clearDrafts(prefix: string): void {
  for (const k of [...store.keys()]) if (k.startsWith(prefix)) store.delete(k);
}

export function clearAllDrafts(): void {
  store.clear();
}

/** La sesión se bloqueó sola (inactividad o segundo plano): se conservan los borradores 20 min. */
export function markAutoLocked(): void {
  lockedAt = Date.now();
  window.clearTimeout(expireTimer);
  expireTimer = window.setTimeout(clearAllDrafts, DRAFT_TTL_MS);
}

/** Al volver a entrar: indica si se restauró la sesión anterior. */
export function markUnlocked(): boolean {
  window.clearTimeout(expireTimer);
  const restored = lockedAt !== null && Date.now() - lockedAt <= DRAFT_TTL_MS;
  lockedAt = null;
  if (!restored) clearAllDrafts();
  lastUnlockRestored = restored;
  return restored;
}

export function wasSessionRestored(): boolean {
  return lastUnlockRestored;
}
