import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getMeta, setMeta } from '../db/db';
import * as auth from './authService';
import type { SessionUser } from './authService';
import { disableBiometric, unlockWithBiometric } from './biometric';
import { refreshNotifications } from '../lib/notifications';
import { syncWidgets } from '../lib/widgets';
import { clearAllDrafts, markAutoLocked, markUnlocked } from '../lib/draft';

type Status = 'loading' | 'setup' | 'login' | 'ready';

interface AuthValue {
  status: Status;
  user: SessionUser | null;
  autoLockMinutes: number;
  login: (username: string, password: string) => Promise<void>;
  loginBiometric: () => Promise<void>;
  register: (username: string, password: string, confirm: string) => Promise<void>;
  logout: () => void;
  setAutoLockMinutes: (minutes: number) => Promise<void>;
  afterWipe: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);
const AUTOLOCK_KEY = 'security.autoLockMinutes';
export const AUTOLOCK_OPTIONS = [1, 3, 5, 10, 30];
const BACKGROUND_GRACE_MS = 30_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [autoLockMinutes, setAutoLock] = useState(5);
  const lastActivity = useRef(Date.now());
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    (async () => {
      setAutoLock(await getMeta<number>(AUTOLOCK_KEY, 5));
      setStatus((await auth.hasAccount()) ? 'login' : 'setup');
    })();
  }, []);

  /** Cierre de sesión manual: se descartan los borradores. */
  const logout = useCallback(() => {
    auth.lockData(); // borra la llave de datos de la memoria
    clearAllDrafts();
    setUser(null);
    setStatus('login');
  }, []);

  /** Bloqueo automático: se conservan los borradores por 20 minutos. */
  const autoLock = useCallback(() => {
    auth.lockData();
    markAutoLocked();
    setUser(null);
    setStatus('login');
  }, []);

  // Bloqueo automático por inactividad y al dejar la app en segundo plano.
  useEffect(() => {
    if (status !== 'ready') return;
    lastActivity.current = Date.now();
    const touch = () => {
      lastActivity.current = Date.now();
    };
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt.current = Date.now();
      } else if (hiddenAt.current && Date.now() - hiddenAt.current > BACKGROUND_GRACE_MS) {
        autoLock();
      } else {
        hiddenAt.current = null;
      }
    };
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity.current > autoLockMinutes * 60_000) autoLock();
    }, 10_000);
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [status, autoLockMinutes, autoLock]);

  const value = useMemo<AuthValue>(
    () => ({
      status,
      user,
      autoLockMinutes,
      login: async (username, password) => {
        const u = await auth.login({ username, password });
        markUnlocked();
        setUser(u);
        setStatus('ready');
      },
      loginBiometric: async () => {
        const { username, dataKey } = await unlockWithBiometric();
        try {
          const u = await auth.loginWithDataKey(username, dataKey);
          markUnlocked();
          setUser(u);
          setStatus('ready');
        } finally {
          dataKey.fill(0);
        }
      },
      register: async (username, password, confirm) => {
        const u = await auth.register({ username, password, confirm });
        clearAllDrafts();
        markUnlocked();
        setUser(u);
        setStatus('ready');
      },
      logout,
      setAutoLockMinutes: async (minutes) => {
        if (!AUTOLOCK_OPTIONS.includes(minutes)) return;
        await setMeta(AUTOLOCK_KEY, minutes);
        setAutoLock(minutes);
      },
      afterWipe: () => {
        void disableBiometric();
        void refreshNotifications(); // sin configuración: cancela las pendientes
        void syncWidgets([]); // los widgets quedan vacíos
        setUser(null);
        setAutoLock(5);
        setStatus('setup');
      },
    }),
    [status, user, autoLockMinutes, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
