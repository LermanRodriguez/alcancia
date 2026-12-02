import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';
const KEY = 'alcancia.theme';
const ACCENT_KEY = 'alcancia.accent';

/** Colores de acento disponibles (el verde es el original). Los valores viven en index.css. */
export const ACCENTS = [
  { id: 'green', label: 'Verde', swatch: '#1f8a5b' },
  { id: 'blue', label: 'Azul', swatch: '#2563eb' },
  { id: 'purple', label: 'Morado', swatch: '#7c3aed' },
  { id: 'pink', label: 'Rosa', swatch: '#db2777' },
  { id: 'orange', label: 'Naranja', swatch: '#ea580c' },
  { id: 'teal', label: 'Turquesa', swatch: '#0d9488' },
  { id: 'gold', label: 'Dorado', swatch: '#b7791f' },
  { id: 'slate', label: 'Grafito', swatch: '#475569' },
] as const;
export type Accent = (typeof ACCENTS)[number]['id'];

function readAccent(): Accent {
  try {
    const v = localStorage.getItem(ACCENT_KEY);
    return ACCENTS.some((a) => a.id === v) ? (v as Accent) : 'green';
  } catch {
    return 'green';
  }
}

export function applyAccent(accent: Accent = readAccent()): void {
  if (accent === 'green') delete document.documentElement.dataset.accent;
  else document.documentElement.dataset.accent = accent;
}

function readMode(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
  } catch {
    return 'system';
  }
}

function resolve(mode: ThemeMode): 'light' | 'dark' {
  if (mode !== 'system') return mode;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(mode: ThemeMode = readMode()): void {
  applyAccent();
  const resolved = resolve(mode);
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#0e1311' : '#f5f6f3');
}

const ThemeContext = createContext<{ mode: ThemeMode; setMode: (m: ThemeMode) => void; accent: Accent; setAccent: (a: Accent) => void } | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readMode);

  useEffect(() => {
    applyTheme(mode);
    if (mode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [mode]);

  const setMode = useCallback((m: ThemeMode) => {
    try {
      localStorage.setItem(KEY, m);
    } catch {
      /* almacenamiento no disponible */
    }
    setModeState(m);
  }, []);

  const [accent, setAccentState] = useState<Accent>(readAccent);
  const setAccent = useCallback((a: Accent) => {
    try {
      localStorage.setItem(ACCENT_KEY, a);
    } catch {
      /* almacenamiento no disponible */
    }
    applyAccent(a);
    setAccentState(a);
  }, []);

  const value = useMemo(() => ({ mode, setMode, accent, setAccent }), [mode, setMode, accent, setAccent]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme debe usarse dentro de ThemeProvider');
  return ctx;
}
