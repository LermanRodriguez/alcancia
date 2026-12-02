import { useSyncExternalStore } from 'react';
import type { BudgetItem, Goal, Movement } from '../db/types';
import { percent } from './format';

export interface AchievementData {
  goals: Goal[];
  items: BudgetItem[];
  movements: Movement[];
}

export interface Achievement {
  id: string;
  emoji: string;
  title: string;
  description: string;
  /** Progreso actual y objetivo (desbloqueado cuando current >= target). */
  progress: (d: AchievementData) => { current: number; target: number };
}

// ---------- utilidades ----------
const balance = (ms: Movement[]) => ms.reduce((s, m) => s + (m.type === 'deposit' ? m.amount : -m.amount), 0);
const goalTotal = (d: AchievementData, id: number) => d.items.filter((i) => i.goalId === id && !i.purchased).reduce((s, i) => s + i.amount, 0);
const goalSaved = (d: AchievementData, id: number) => balance(d.movements.filter((m) => m.goalId === id));
const bestPct = (d: AchievementData) =>
  Math.max(0, ...d.goals.map((g) => (goalTotal(d, g.id!) > 0 ? percent(goalSaved(d, g.id!), goalTotal(d, g.id!)) : 0)));
const completedGoals = (d: AchievementData) => d.goals.filter((g) => goalTotal(d, g.id!) > 0 && goalSaved(d, g.id!) >= goalTotal(d, g.id!));

/** Semana ISO (lunes) de una fecha YYYY-MM-DD, como número de semanas desde 1970. */
function weekIndex(iso: string): number {
  const days = Math.floor(Date.parse(iso + 'T00:00:00Z') / 86_400_000);
  return Math.floor((days + 3) / 7); // 1970-01-01 fue jueves
}

function longestWeekStreak(ms: Movement[]): number {
  const weeks = [...new Set(ms.filter((m) => m.type === 'deposit').map((m) => weekIndex(m.date)))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  for (let i = 0; i < weeks.length; i++) {
    run = i > 0 && weeks[i] === weeks[i - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

const flag = (ok: boolean) => ({ current: ok ? 1 : 0, target: 1 });

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-goal', emoji: '🎯', title: 'Soñador', description: 'Crea tu primera meta', progress: (d) => flag(d.goals.length > 0) },
  { id: 'first-deposit', emoji: '🌱', title: 'Primer paso', description: 'Registra tu primer ahorro', progress: (d) => flag(d.movements.some((m) => m.type === 'deposit')) },
  { id: 'planner', emoji: '📝', title: 'Planificador', description: 'Agrega 5 artículos a tus presupuestos', progress: (d) => ({ current: d.items.length, target: 5 }) },
  { id: 'deadline', emoji: '🧭', title: 'Visionario', description: 'Ponle fecha límite a una meta', progress: (d) => flag(d.goals.some((g) => !!g.deadline)) },
  {
    id: 'style',
    emoji: '🎨',
    title: 'Con estilo',
    description: 'Personaliza el emoji y el color de una meta',
    progress: (d) => flag(d.goals.some((g) => !!g.emoji && g.emoji !== '🎯' && !!g.color && g.color !== '#1f8a5b')),
  },
  { id: 'pct-25', emoji: '🥉', title: 'Buen comienzo', description: 'Llega al 25% de una meta', progress: (d) => ({ current: bestPct(d), target: 25 }) },
  { id: 'pct-50', emoji: '🥈', title: 'Mitad del camino', description: 'Llega al 50% de una meta', progress: (d) => ({ current: bestPct(d), target: 50 }) },
  { id: 'pct-75', emoji: '🥇', title: 'Recta final', description: 'Llega al 75% de una meta', progress: (d) => ({ current: bestPct(d), target: 75 }) },
  { id: 'goal-done', emoji: '🏆', title: 'Meta cumplida', description: 'Completa tu primera meta', progress: (d) => ({ current: completedGoals(d).length, target: 1 }) },
  { id: 'goal-3', emoji: '👑', title: 'Imparable', description: 'Completa 3 metas', progress: (d) => ({ current: completedGoals(d).length, target: 3 }) },
  {
    id: 'on-time',
    emoji: '⏱️',
    title: 'Puntual',
    description: 'Cumple una meta antes de su fecha límite',
    progress: (d) =>
      flag(
        completedGoals(d).some((g) => {
          if (!g.deadline || !g.completedAt) return false;
          const done = new Date(g.completedAt - new Date(g.completedAt).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
          return done <= g.deadline;
        }),
      ),
  },
  {
    id: 'no-withdrawals',
    emoji: '🧘',
    title: 'Disciplina de acero',
    description: 'Cumple una meta sin hacer ningún retiro',
    progress: (d) => flag(completedGoals(d).some((g) => !d.movements.some((m) => m.goalId === g.id && m.type === 'withdrawal'))),
  },
  { id: 'saved-100k', emoji: '💵', title: 'Primeros $100.000', description: 'Junta $100.000 entre todas tus metas', progress: (d) => ({ current: balance(d.movements), target: 100_000 }) },
  { id: 'saved-500k', emoji: '💰', title: 'Medio millón', description: 'Junta $500.000 entre todas tus metas', progress: (d) => ({ current: balance(d.movements), target: 500_000 }) },
  { id: 'saved-1m', emoji: '🤑', title: 'Millonario', description: 'Junta $1.000.000 entre todas tus metas', progress: (d) => ({ current: balance(d.movements), target: 1_000_000 }) },
  { id: 'streak-4', emoji: '🔥', title: 'Constancia', description: 'Ahorra 4 semanas seguidas', progress: (d) => ({ current: longestWeekStreak(d.movements), target: 4 }) },
  { id: 'streak-12', emoji: '📅', title: 'Hábito de hierro', description: 'Ahorra 12 semanas seguidas', progress: (d) => ({ current: longestWeekStreak(d.movements), target: 12 }) },
  {
    id: 'locations',
    emoji: '🗂️',
    title: 'Organizado',
    description: 'Guarda tu dinero en 3 ubicaciones distintas',
    progress: (d) => ({ current: new Set(d.movements.map((m) => m.location.toLowerCase()).filter(Boolean)).size, target: 3 }),
  },
  { id: 'movements-25', emoji: '✍️', title: 'Buen registro', description: 'Registra 25 movimientos', progress: (d) => ({ current: d.movements.length, target: 25 }) },
  { id: 'purchased', emoji: '🛍️', title: 'De compras', description: 'Marca un artículo como comprado', progress: (d) => flag(d.items.some((i) => i.purchased)) },

  // ---------- 30 logros adicionales ----------
  { id: 'goals-3', emoji: '🗺️', title: 'Ambicioso', description: 'Crea 3 metas', progress: (d) => ({ current: d.goals.length, target: 3 }) },
  { id: 'goals-5', emoji: '🌠', title: 'Gran soñador', description: 'Crea 5 metas', progress: (d) => ({ current: d.goals.length, target: 5 }) },
  { id: 'goal-5', emoji: '🦁', title: 'Leyenda', description: 'Completa 5 metas', progress: (d) => ({ current: completedGoals(d).length, target: 5 }) },
  { id: 'goal-10', emoji: '🐉', title: 'Maestro del ahorro', description: 'Completa 10 metas', progress: (d) => ({ current: completedGoals(d).length, target: 10 }) },
  { id: 'pct-90', emoji: '🏁', title: 'Casi casi', description: 'Llega al 90% de una meta', progress: (d) => ({ current: bestPct(d), target: 90 }) },
  { id: 'saved-50k', emoji: '🪙', title: 'Primeras monedas', description: 'Junta $50.000 entre todas tus metas', progress: (d) => ({ current: balance(d.movements), target: 50_000 }) },
  { id: 'saved-250k', emoji: '💴', title: 'Cuarto de millón', description: 'Junta $250.000 entre todas tus metas', progress: (d) => ({ current: balance(d.movements), target: 250_000 }) },
  { id: 'saved-2m', emoji: '💎', title: 'Doble millón', description: 'Junta $2.000.000 entre todas tus metas', progress: (d) => ({ current: balance(d.movements), target: 2_000_000 }) },
  { id: 'saved-5m', emoji: '🏦', title: 'Magnate', description: 'Junta $5.000.000 entre todas tus metas', progress: (d) => ({ current: balance(d.movements), target: 5_000_000 }) },
  { id: 'saved-10m', emoji: '🦆', title: 'Tío rico', description: 'Junta $10.000.000 entre todas tus metas', progress: (d) => ({ current: balance(d.movements), target: 10_000_000 }) },
  { id: 'deposit-100k', emoji: '💪', title: 'Gran aporte', description: 'Haz un solo ingreso de $100.000 o más', progress: (d) => flag(deposits(d).some((m) => m.amount >= 100_000)) },
  { id: 'deposit-500k', emoji: '🚀', title: 'Aporte épico', description: 'Haz un solo ingreso de $500.000 o más', progress: (d) => flag(deposits(d).some((m) => m.amount >= 500_000)) },
  { id: 'deposits-10', emoji: '🔟', title: 'Diez de diez', description: 'Registra 10 ingresos', progress: (d) => ({ current: deposits(d).length, target: 10 }) },
  { id: 'deposits-50', emoji: '🎖️', title: 'Medio centenar', description: 'Registra 50 ingresos', progress: (d) => ({ current: deposits(d).length, target: 50 }) },
  { id: 'deposits-100', emoji: '💯', title: 'Centenario', description: 'Registra 100 ingresos', progress: (d) => ({ current: deposits(d).length, target: 100 }) },
  { id: 'streak-2', emoji: '✨', title: 'Arranque', description: 'Ahorra 2 semanas seguidas', progress: (d) => ({ current: longestWeekStreak(d.movements), target: 2 }) },
  { id: 'streak-8', emoji: '🌙', title: 'Dos meses firmes', description: 'Ahorra 8 semanas seguidas', progress: (d) => ({ current: longestWeekStreak(d.movements), target: 8 }) },
  { id: 'streak-26', emoji: '☀️', title: 'Medio año constante', description: 'Ahorra 26 semanas seguidas', progress: (d) => ({ current: longestWeekStreak(d.movements), target: 26 }) },
  { id: 'streak-52', emoji: '🌍', title: 'Un año imparable', description: 'Ahorra 52 semanas seguidas', progress: (d) => ({ current: longestWeekStreak(d.movements), target: 52 }) },
  { id: 'daily-7', emoji: '📆', title: 'Semana perfecta', description: 'Ahorra 7 días seguidos', progress: (d) => ({ current: longestDayStreak(d.movements), target: 7 }) },
  { id: 'locations-5', emoji: '👛', title: 'Multibolsillo', description: 'Guarda tu dinero en 5 ubicaciones distintas', progress: (d) => ({ current: new Set(d.movements.map((m) => m.location.toLowerCase()).filter(Boolean)).size, target: 5 }) },
  { id: 'items-15', emoji: '📋', title: 'Lista larga', description: 'Agrega 15 artículos a tus presupuestos', progress: (d) => ({ current: d.items.length, target: 15 }) },
  { id: 'purchased-5', emoji: '🛒', title: 'Comprador inteligente', description: 'Marca 5 artículos como comprados', progress: (d) => ({ current: d.items.filter((i) => i.purchased).length, target: 5 }) },
  {
    id: 'all-purchased',
    emoji: '✅',
    title: 'Lista completa',
    description: 'Marca como comprados todos los artículos de una meta (mínimo 2)',
    progress: (d) =>
      flag(
        d.goals.some((g) => {
          const its = d.items.filter((i) => i.goalId === g.id);
          return its.length >= 2 && its.every((i) => i.purchased);
        }),
      ),
  },
  { id: 'on-time-3', emoji: '⌚', title: 'Reloj suizo', description: 'Cumple 3 metas antes de su fecha límite', progress: (d) => ({ current: onTimeGoals(d).length, target: 3 }) },
  { id: 'colors-5', emoji: '🌈', title: 'Arcoíris', description: 'Usa 5 colores distintos en tus metas', progress: (d) => ({ current: new Set(d.goals.map((g) => g.color)).size, target: 5 }) },
  { id: 'archived', emoji: '🗄️', title: 'Ordenado', description: 'Archiva una meta cumplida', progress: (d) => flag(d.goals.some((g) => g.archived)) },
  { id: 'big-goal', emoji: '🏔️', title: 'Pensando en grande', description: 'Crea una meta de $1.000.000 o más', progress: (d) => flag(d.goals.some((g) => d.items.filter((i) => i.goalId === g.id).reduce((s, i) => s + i.amount, 0) >= 1_000_000)) },
  {
    id: 'quick',
    emoji: '⚡',
    title: 'Relámpago',
    description: 'Completa una meta en 30 días o menos',
    progress: (d) => flag(completedGoals(d).some((g) => !!g.completedAt && g.completedAt - g.createdAt <= 30 * 86_400_000)),
  },
  {
    id: 'weekend',
    emoji: '🎉',
    title: 'Fin de semana productivo',
    description: 'Ahorra un sábado o un domingo',
    progress: (d) => flag(deposits(d).some((m) => [0, 6].includes(new Date(m.date + 'T00:00:00Z').getUTCDay()))),
  },
];

function deposits(d: AchievementData) {
  return d.movements.filter((m) => m.type === 'deposit');
}

function onTimeGoals(d: AchievementData) {
  return completedGoals(d).filter((g) => {
    if (!g.deadline || !g.completedAt) return false;
    const done = new Date(g.completedAt - new Date(g.completedAt).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    return done <= g.deadline;
  });
}

function longestDayStreak(ms: Movement[]): number {
  const days = [...new Set(ms.filter((m) => m.type === 'deposit').map((m) => Math.floor(Date.parse(m.date + 'T00:00:00Z') / 86_400_000)))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && days[i] === days[i - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

export function evaluate(d: AchievementData) {
  return ACHIEVEMENTS.map((a) => {
    const p = a.progress(d);
    return { ...a, current: Math.min(p.current, p.target), target: p.target, unlocked: p.current >= p.target };
  });
}

// ---------- cola de avisos "logro desbloqueado" ----------
let queue: Achievement[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function announce(list: Achievement[]): void {
  queue = [...queue, ...list];
  emit();
}

export function nextAnnouncement(): void {
  queue = queue.slice(1);
  emit();
}

export function useAnnouncement(): Achievement | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => queue[0] ?? null,
  );
}
