import { useSyncExternalStore } from 'react';

// Almacén global para la barra "Deshacer" tras eliminar algo.
export interface UndoEntry {
  id: number;
  label: string;
  undo: () => Promise<void>;
}

const DURATION_MS = 6000;
let current: UndoEntry | null = null;
let timer = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function offerUndo(label: string, undo: () => Promise<void>): void {
  window.clearTimeout(timer);
  current = { id: Date.now(), label, undo };
  emit();
  timer = window.setTimeout(dismissUndo, DURATION_MS);
}

export function dismissUndo(): void {
  window.clearTimeout(timer);
  current = null;
  emit();
}

export function useUndo(): UndoEntry | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

export const UNDO_DURATION_MS = DURATION_MS;
