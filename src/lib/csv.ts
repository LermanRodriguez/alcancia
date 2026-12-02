import type { BudgetItem, FieldDef, Goal, Movement } from '../db/types';
import { formatDate } from './format';

type Cell = string | number | null | undefined;

/** Escapa una celda CSV y neutraliza inyección de fórmulas (=, +, -, @) al abrir en Excel. */
function cell(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  let s = value;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV con separador ";" y BOM UTF-8 para que Excel en español lo abra bien. */
export function toCSV(rows: Cell[][]): Blob {
  const text = rows.map((r) => r.map(cell).join(';')).join('\r\n');
  return new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
}

export function goalToCSV(goal: Goal, items: BudgetItem[], movements: Movement[], fields: FieldDef[]): Blob {
  const extraBudget = fields.filter((f) => f.table === 'budget' && !f.builtin);
  const extraMov = fields.filter((f) => f.table === 'movements' && !f.builtin);
  const rows: Cell[][] = [
    ['Meta', goal.name],
    ['Descripción', goal.description],
    ['Fecha límite', goal.deadline ? formatDate(goal.deadline) : 'Sin fecha'],
    [],
    ['PRESUPUESTO'],
    ['Artículo', 'Precio', 'Comprado', ...extraBudget.map((f) => f.label)],
    ...items.map((i) => [i.name, i.amount, i.purchased ? 'Sí' : 'No', ...extraBudget.map((f) => i.extra[f.key])]),
    [],
    ['MOVIMIENTOS'],
    ['Fecha', 'Tipo', 'Concepto', 'Valor', 'Ubicación', ...extraMov.map((f) => f.label)],
    ...movements.map((m) => [
      formatDate(m.date),
      m.type === 'deposit' ? 'Ingreso' : 'Retiro',
      m.concept,
      m.type === 'deposit' ? m.amount : -m.amount,
      m.location,
      ...extraMov.map((f) => m.extra[f.key]),
    ]),
  ];
  return toCSV(rows);
}
