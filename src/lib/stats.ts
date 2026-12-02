import type { Movement } from '../db/types';
import { todayISO } from './format';

export type Period = 'all' | 'week' | 'month';

export interface DayPoint {
  date: string; // YYYY-MM-DD
  balance: number; // saldo acumulado al final del día
  deposits: number;
  withdrawals: number;
  future: boolean;
}

export interface PeriodStats {
  start: string;
  end: string;
  label: string;
  points: DayPoint[];
  opening: number; // saldo antes del periodo
  closing: number; // saldo al último día transcurrido
  deposits: number;
  withdrawals: number;
  movementsCount: number;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_LONG = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

// Fechas en UTC para no depender de la zona horaria al sumar días.
function toDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function toISO(date: Date): string {
  return date.toISOString().slice(0, 10);
}
function addDays(iso: string, days: number): string {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toISO(d);
}

export function weekdayOf(iso: string): string {
  return WEEKDAYS[toDate(iso).getUTCDay()];
}

export function shortDate(iso: string): string {
  const d = toDate(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** Rango del periodo: semana de lunes a domingo o mes calendario. offset 0 = actual, -1 = anterior… */
export function periodRange(period: Period, offset: number, today = todayISO()): { start: string; end: string; label: string } {
  const t = toDate(today);
  if (period === 'week') {
    const mondayShift = (t.getUTCDay() + 6) % 7;
    const start = addDays(today, -mondayShift + offset * 7);
    const end = addDays(start, 6);
    const s = toDate(start);
    const e = toDate(end);
    const label =
      s.getUTCMonth() === e.getUTCMonth()
        ? `${s.getUTCDate()} – ${e.getUTCDate()} ${MONTHS[e.getUTCMonth()]} ${e.getUTCFullYear()}`
        : `${shortDate(start)} – ${shortDate(end)} ${e.getUTCFullYear()}`;
    return { start, end, label };
  }
  const first = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + offset, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  return { start: toISO(first), end: toISO(last), label: `${MONTHS_LONG[first.getUTCMonth()]} ${first.getUTCFullYear()}` };
}

export function computeStats(movements: Movement[], period: Period, offset: number): PeriodStats {
  const today = todayISO();
  let range: { start: string; end: string; label: string };
  if (period === 'all') {
    // Todo el historial: desde el primer movimiento hasta hoy (incluye todos los movimientos).
    const dates = movements.map((m) => m.date).sort();
    const first = dates[0] && dates[0] < today ? dates[0] : today;
    const last = dates.length && dates[dates.length - 1] > today ? dates[dates.length - 1] : today;
    range = { start: first, end: last, label: `Desde el ${shortDate(first)} ${first.slice(0, 4)}` };
  } else {
    range = periodRange(period, offset, today);
  }
  const { start, end, label } = range;

  let opening = 0;
  const byDay = new Map<string, { deposits: number; withdrawals: number }>();
  for (const m of movements) {
    const signed = m.type === 'deposit' ? m.amount : -m.amount;
    if (m.date < start) {
      opening += signed;
    } else if (m.date <= end) {
      const day = byDay.get(m.date) ?? { deposits: 0, withdrawals: 0 };
      if (m.type === 'deposit') day.deposits += m.amount;
      else day.withdrawals += m.amount;
      byDay.set(m.date, day);
    }
  }

  const points: DayPoint[] = [];
  let balance = opening;
  let deposits = 0;
  let withdrawals = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const day = byDay.get(d) ?? { deposits: 0, withdrawals: 0 };
    balance += day.deposits - day.withdrawals;
    deposits += day.deposits;
    withdrawals += day.withdrawals;
    points.push({ date: d, balance, deposits: day.deposits, withdrawals: day.withdrawals, future: d > today });
  }
  const elapsed = points.filter((p) => !p.future);
  const movementsCount = movements.filter((m) => m.date >= start && m.date <= end).length;

  return {
    start,
    end,
    label,
    points,
    opening,
    closing: elapsed.length ? elapsed[elapsed.length - 1].balance : opening,
    deposits,
    withdrawals,
    movementsCount,
  };
}

/** Ticks "bonitos" para el eje Y (1, 2, 2.5, 5 × 10^n). */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (max === min) {
    max = min === 0 ? 1000 : max * 1.2;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) ?? 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));
  return ticks;
}
