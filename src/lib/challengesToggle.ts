// Interruptor de la sección "Retos" (Configuración). Apagado no se ve en ningún lado.
import { useSyncExternalStore } from 'react';

const KEY = 'challenges.enabled';
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

let enabled = read();

export function challengesEnabled(): boolean {
  return enabled;
}

export function setChallengesEnabled(on: boolean): void {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* almacenamiento no disponible */
  }
  listeners.forEach((l) => l());
}

export function useChallengesEnabled(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => enabled,
  );
}
