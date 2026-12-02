// Retos de ahorro: 52 semanas, racha diaria y redondeo. Cada reto va atado a una meta:
// lo que se ahorra en el reto se registra como ingreso de esa meta.
import { db } from './db';
import { addChallengeDeposit, deleteMovement, normalizeGoal } from './repo';
import type { Challenge, ChallengeKind, Goal, Movement } from './types';
import { money, todayISO } from '../lib/format';
import { ValidationError } from '../lib/validation';

export const WEEKS = 52;
export const ROUNDUP_STEPS = [1_000, 2_000, 5_000, 10_000, 50_000];
/** Suma 1 + 2 + … + 52: el total del reto es base × 1.378. */
const WEEK_FACTOR = (WEEKS * (WEEKS + 1)) / 2;

export const CHALLENGE_INFO: Record<ChallengeKind, { emoji: string; title: string; description: string }> = {
  weeks52: {
    emoji: '🗓️',
    title: '52 semanas',
    description: 'La semana 1 ahorras el monto base, la semana 2 el doble… hasta la semana 52. Puedes tachar las semanas en el orden que quieras.',
  },
  streak: {
    emoji: '🔥',
    title: 'Racha diaria',
    description: 'Ahorra algo todos los días. Cada 7 días seguidos ganas un salvavidas 🛟 que te cubre si un día se te olvida (máximo 2).',
  },
  roundup: {
    emoji: '🪙',
    title: 'Redondeo',
    description: 'Cuando registres un ingreso como $18.700, te proponemos redondearlo a $20.000. La diferencia va a la meta del reto.',
  },
};

// ---------- Consultas ----------
export interface ChallengeView {
  challenge: Challenge;
  goal: Goal;
  movements: Movement[]; // movimientos de la meta del reto
}

/** Retos cuyas metas se ven (no ocultas ni en la papelera). */
export async function listChallenges(): Promise<ChallengeView[]> {
  const [challenges, goals, movements] = await Promise.all([db.challenges.toArray(), db.goals.toArray(), db.movements.toArray()]);
  const byId = new Map(goals.map((g) => [g.id!, normalizeGoal(g)]));
  return challenges
    .filter((c) => {
      const g = byId.get(c.goalId);
      return g && !g.hidden && !g.deletedAt;
    })
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || b.createdAt - a.createdAt)
    .map((c) => ({ challenge: c, goal: byId.get(c.goalId)!, movements: movements.filter((m) => m.goalId === c.goalId) }));
}

// ---------- 52 semanas ----------
export const weekAmount = (c: Challenge, week: number) => c.base * week;
export const weeksTotal = (c: Challenge) => c.base * WEEK_FACTOR;

/** Semanas cumplidas (solo cuentan si el ingreso todavía existe). */
export function doneWeeks(c: Challenge, movements: Movement[]): number[] {
  const ids = new Set(movements.map((m) => m.id));
  return Object.entries(c.weeks ?? {})
    .filter(([, movId]) => ids.has(movId))
    .map(([w]) => Number(w))
    .sort((a, b) => a - b);
}

// ---------- Racha ----------
export type DayState = 'done' | 'frozen' | 'miss' | 'pending' | 'none';
export interface StreakState {
  current: number;
  best: number;
  freezes: number;
  todayDone: boolean;
  /** Últimos 14 días, del más viejo a hoy. */
  days: { date: string; state: DayState }[];
}

const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Recalcula la racha desde que empezó el reto con los ingresos de la meta (las transferencias no cuentan).
 * Un día cuenta si lo ingresado ese día llega al mínimo del reto.
 */
export function computeStreak(c: Challenge, movements: Movement[], today = todayISO()): StreakState {
  const perDay = new Map<string, number>();
  for (const m of movements) {
    if (m.type !== 'deposit' || m.transferId || m.date < c.startDate) continue;
    perDay.set(m.date, (perDay.get(m.date) ?? 0) + m.amount);
  }
  const min = Math.max(1, c.base);
  let current = 0;
  let best = 0;
  let freezes = 0;
  const states: { date: string; state: DayState }[] = [];
  for (let d = c.startDate; d <= today; d = addDays(d, 1)) {
    let state: DayState;
    if ((perDay.get(d) ?? 0) >= min) {
      current++;
      best = Math.max(best, current);
      if (current % 7 === 0 && freezes < 2) freezes++;
      state = 'done';
    } else if (d === today) {
      state = 'pending'; // todavía hay tiempo hoy
    } else if (current > 0 && freezes > 0) {
      freezes--;
      state = 'frozen';
    } else {
      current = 0;
      state = 'miss';
    }
    states.push({ date: d, state });
  }
  const last = states.slice(-14);
  while (last.length < 14) last.unshift({ date: addDays(last[0]?.date ?? addDays(today, 1), -1), state: 'none' }); // antes de empezar el reto
  return { current, best, freezes, todayDone: (perDay.get(today) ?? 0) >= min, days: last };
}

// ---------- Redondeo ----------
export function roundupTotal(c: Challenge, movements: Movement[]) {
  const mine = movements.filter((m) => m.challengeId === c.id);
  return { amount: mine.reduce((s, m) => s + m.amount, 0), count: mine.length };
}

/** Si hay un reto de redondeo activo y el monto no es "redondo", devuelve cuánto falta para redondearlo. */
export async function roundupSuggestion(amount: number): Promise<{ challenge: Challenge; goal: Goal; extra: number; rounded: number } | null> {
  const list = await listChallenges();
  const r = list.find((v) => v.challenge.kind === 'roundup' && v.challenge.status === 'active');
  if (!r) return null;
  const step = r.challenge.base;
  const rounded = Math.ceil(amount / step) * step;
  const extra = rounded - amount;
  return extra > 0 ? { challenge: r.challenge, goal: r.goal, extra, rounded } : null;
}

// ---------- Cambios ----------
function assertBase(kind: ChallengeKind, base: number) {
  if (!Number.isInteger(base)) throw new ValidationError('El monto debe ser un número entero');
  if (kind === 'weeks52' && (base < 100 || base > 1_000_000)) throw new ValidationError('El monto de la semana 1 debe estar entre $100 y $1.000.000');
  if (kind === 'streak' && (base < 0 || base > 10_000_000)) throw new ValidationError('El mínimo diario no es válido');
  if (kind === 'roundup' && !ROUNDUP_STEPS.includes(base)) throw new ValidationError('Elige a cuánto redondear');
}

export async function createChallenge(input: { kind: ChallengeKind; goalId: number; base: number }): Promise<number> {
  if (!(input.kind in CHALLENGE_INFO)) throw new ValidationError('Tipo de reto inválido');
  assertBase(input.kind, input.base);
  return db.transaction('rw', db.goals, db.challenges, async () => {
    const goal = await db.goals.get(input.goalId);
    if (!goal || goal.hidden || goal.deletedAt) throw new ValidationError('Elige la meta del reto');
    if (input.kind === 'roundup' && (await db.challenges.toArray()).some((c) => c.kind === 'roundup' && c.status === 'active')) {
      throw new ValidationError('Ya tienes un reto de redondeo activo. Elimínalo para crear otro.');
    }
    return (await db.challenges.add({
      kind: input.kind,
      goalId: input.goalId,
      base: input.base,
      weeks: input.kind === 'weeks52' ? {} : undefined,
      startDate: todayISO(),
      status: 'active',
      createdAt: Date.now(),
    })) as number;
  });
}

async function getChallenge(id: number, kind: ChallengeKind): Promise<Challenge> {
  const c = await db.challenges.get(id);
  if (!c || c.kind !== kind) throw new ValidationError('El reto ya no existe');
  return c;
}

/** Cumple una semana del reto: registra el ingreso en la meta. */
export async function checkWeek(id: number, week: number, location: string): Promise<{ completed: boolean }> {
  if (!Number.isInteger(week) || week < 1 || week > WEEKS) throw new ValidationError('Semana inválida');
  const c = await getChallenge(id, 'weeks52');
  const movements = await db.movements.where('goalId').equals(c.goalId).toArray();
  if (doneWeeks(c, movements).includes(week)) throw new ValidationError('Esa semana ya está cumplida');
  const movId = await addChallengeDeposit(c.goalId, id, {
    amount: weekAmount(c, week),
    concept: `🗓️ Reto 52 semanas · semana ${week}`,
    location,
  });
  const weeks = { ...(c.weeks ?? {}), [week]: movId };
  const done = doneWeeks({ ...c, weeks }, [...movements, { id: movId } as Movement]).length === WEEKS;
  await db.challenges.update(id, { weeks, status: done ? 'done' : 'active', completedAt: done ? Date.now() : undefined });
  return { completed: done };
}

/** Desmarca una semana: elimina el ingreso que se había registrado. */
export async function uncheckWeek(id: number, week: number): Promise<void> {
  const c = await getChallenge(id, 'weeks52');
  const movId = c.weeks?.[week];
  if (movId && (await db.movements.get(movId))) await deleteMovement(movId);
  const weeks = { ...(c.weeks ?? {}) };
  delete weeks[week];
  await db.challenges.update(id, { weeks, status: 'active', completedAt: undefined });
}

export async function streakDeposit(id: number, amount: number, location: string): Promise<void> {
  const c = await getChallenge(id, 'streak');
  if (amount < Math.max(1, c.base)) throw new ValidationError(`El mínimo del reto es ${money(Math.max(1, c.base))}`);
  await addChallengeDeposit(c.goalId, id, { amount, concept: '🔥 Racha de ahorro', location });
}

export async function applyRoundup(id: number, extra: number, original: number, location: string, date: string): Promise<void> {
  await getChallenge(id, 'roundup');
  const c = (await db.challenges.get(id))!;
  await addChallengeDeposit(c.goalId, id, { amount: extra, concept: `🪙 Redondeo de ${money(original)}`, location, date });
}

/** Elimina el reto. Lo que ya ahorraste se queda en la meta. */
export async function deleteChallenge(id: number): Promise<void> {
  await db.challenges.delete(id);
}
