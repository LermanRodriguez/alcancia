// Proyección "a este ritmo terminas el…": usa el ritmo de ahorro neto reciente de la meta.
import type { Movement } from '../db/types';
import { todayISO } from './format';

const DAY = 86_400_000;
/** Ventana para medir el ritmo: lo reciente pesa más que lo de hace meses. */
const WINDOW_DAYS = 60;
/** Con menos historial el cálculo no es confiable. */
const MIN_DAYS = 7;

export type Projection =
  | { status: 'done' }
  | { status: 'not-enough'; daysNeeded: number }
  | { status: 'stalled'; perWeek: number }
  | {
      status: 'ok';
      perWeek: number;
      etaISO: string;
      daysToGo: number;
      /** Días de diferencia con la fecha límite (positivo = llega antes). Null si la meta no tiene fecha límite. */
      vsDeadline: number | null;
    };

const toUTC = (iso: string) => Date.parse(iso + 'T00:00:00Z');

export function projectGoal(movements: Movement[], total: number, saved: number, deadline: string, today = todayISO()): Projection | null {
  if (total <= 0) return null;
  if (saved >= total) return { status: 'done' };
  if (!movements.length) return { status: 'not-enough', daysNeeded: MIN_DAYS };

  const now = toUTC(today);
  const first = Math.min(...movements.map((m) => toUTC(m.date)));
  const history = Math.floor((now - first) / DAY) + 1;
  if (history < MIN_DAYS) return { status: 'not-enough', daysNeeded: MIN_DAYS - history };

  const windowDays = Math.min(WINDOW_DAYS, history);
  const since = now - (windowDays - 1) * DAY;
  const net = movements
    .filter((m) => toUTC(m.date) >= since)
    .reduce((s, m) => s + (m.type === 'deposit' ? m.amount : -m.amount), 0);
  const perDay = net / windowDays;
  const perWeek = Math.round(perDay * 7);
  if (perDay <= 0) return { status: 'stalled', perWeek };

  const daysToGo = Math.ceil((total - saved) / perDay);
  const eta = new Date(now + daysToGo * DAY).toISOString().slice(0, 10);
  const vsDeadline = deadline ? Math.round((toUTC(deadline) - toUTC(eta)) / DAY) : null;
  return { status: 'ok', perWeek, etaISO: eta, daysToGo, vsDeadline };
}

/** "en 3 días", "en 5 semanas", "en 4 meses", "en 1 año y 2 meses". */
export function inTimeLabel(days: number): string {
  if (days <= 1) return 'mañana';
  if (days < 14) return `en ${days} días`;
  if (days < 60) return `en ${Math.round(days / 7)} semanas`;
  const months = Math.round(days / 30.44);
  if (months < 12) return `en ${months} meses`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  return `en ${y} año${y > 1 ? 's' : ''}${m ? ` y ${m} mes${m > 1 ? 'es' : ''}` : ''}`;
}
