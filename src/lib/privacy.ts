// Modo privado: oculta los montos en pantalla ($ •••••). Es una preferencia del dispositivo, no un dato sensible.
import { useSyncExternalStore } from 'react';

const KEY = 'alcancia.privacy';
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

let hidden = read();

export function isPrivacyOn(): boolean {
  return hidden;
}

export function setPrivacy(on: boolean): void {
  hidden = on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* almacenamiento no disponible */
  }
  listeners.forEach((l) => l());
}

export function togglePrivacy(): void {
  setPrivacy(!hidden);
}

/** Suscribe el componente: se vuelve a dibujar cuando cambia el modo privado. */
export function usePrivacy(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => hidden,
  );
}
