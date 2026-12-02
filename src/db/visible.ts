// Datos visibles: excluye las metas ocultas y todo lo que les pertenece (presupuesto y movimientos).
// Se usa en inicio, estadísticas, logros, widgets, sugerencias y en las exportaciones (Excel / PDF).
import { db } from './db';
import { compareGoals, normalizeGoal } from './repo';
import type { BudgetItem, Goal, Movement } from './types';

export interface VisibleData {
  goals: Goal[];
  items: BudgetItem[];
  movements: Movement[];
  hiddenCount: number;
}

export async function visibleData(): Promise<VisibleData> {
  const [rawGoals, items, movements] = await Promise.all([db.goals.toArray(), db.budgetItems.toArray(), db.movements.toArray()]);
  const goals = rawGoals.map(normalizeGoal).filter((g) => !g.deletedAt); // la papelera nunca cuenta
  const visible = goals.filter((g) => !g.hidden);
  const visibleIds = new Set(visible.map((g) => g.id));
  return {
    goals: visible.sort(compareGoals), // en el orden que eligió el usuario
    items: items.filter((i) => visibleIds.has(i.goalId)),
    movements: movements.filter((m) => visibleIds.has(m.goalId)),
    hiddenCount: goals.length - visible.length,
  };
}

export async function hiddenGoals(): Promise<Goal[]> {
  return (await db.goals.toArray()).map(normalizeGoal).filter((g) => g.hidden && !g.deletedAt);
}

export async function trashedGoals(): Promise<Goal[]> {
  return (await db.goals.toArray())
    .map(normalizeGoal)
    .filter((g) => !!g.deletedAt)
    .sort((a, b) => b.deletedAt! - a.deletedAt!);
}
