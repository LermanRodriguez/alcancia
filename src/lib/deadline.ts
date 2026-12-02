import { todayISO } from './format';

export interface DeadlinePlan {
  daysLeft: number;
  perDay: number;
  perWeek: number;
  status: 'done' | 'overdue' | 'ahead' | 'behind';
  expected: number; // lo que "debería" llevar hoy con un ritmo lineal
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
}

/** Plan para llegar a la meta antes de la fecha límite. */
export function deadlinePlan(deadline: string, createdAt: number, total: number, saved: number): DeadlinePlan | null {
  if (!deadline) return null;
  const today = todayISO();
  const remaining = Math.max(0, total - saved);
  const daysLeft = daysBetween(today, deadline);
  const start = new Date(createdAt - new Date(createdAt).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const span = Math.max(1, daysBetween(start, deadline));
  const elapsed = Math.min(span, Math.max(0, daysBetween(start, today)));
  const expected = Math.round((total * elapsed) / span);

  if (remaining === 0 && total > 0) return { daysLeft, perDay: 0, perWeek: 0, status: 'done', expected };
  if (daysLeft <= 0) return { daysLeft, perDay: remaining, perWeek: remaining, status: 'overdue', expected };
  return {
    daysLeft,
    perDay: Math.ceil(remaining / daysLeft),
    perWeek: Math.ceil(remaining / Math.max(1, Math.ceil(daysLeft / 7))),
    status: saved >= expected ? 'ahead' : 'behind',
    expected,
  };
}

export function daysLeftLabel(days: number): string {
  if (days < 0) return `Venció hace ${-days} ${-days === 1 ? 'día' : 'días'}`;
  if (days === 0) return 'Vence hoy';
  if (days === 1) return 'Falta 1 día';
  return `Faltan ${days} días`;
}
