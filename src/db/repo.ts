import { db } from './db';
import type { BudgetItem, ExtraValues, FieldDef, Goal, Movement, TableKind } from './types';
import { identityRecentlyConfirmed } from '../auth/identity';
import {
  budgetItemSchema,
  deadlineSchema,
  fieldSchema,
  goalSchema,
  movementSchema,
  parseOrThrow,
  validateExtra,
  ValidationError,
  cleanText,
} from '../lib/validation';
import { todayISO } from '../lib/format';

// ---------- Metas ----------
export const DEFAULT_EMOJI = '🎯';
export const DEFAULT_COLOR = '#1f8a5b';

/** Completa valores por defecto en metas creadas con versiones anteriores. */
export function normalizeGoal(g: Goal): Goal {
  return {
    ...g,
    emoji: g.emoji || DEFAULT_EMOJI,
    color: g.color || DEFAULT_COLOR,
    deadline: g.deadline ?? '',
    archived: !!g.archived,
    hidden: !!g.hidden,
    pinned: !!g.pinned,
  };
}

export async function setGoalHidden(id: number, hidden: boolean): Promise<void> {
  if (!hidden && !identityRecentlyConfirmed()) throw new ValidationError('Confirma tu identidad para mostrar metas ocultas');
  const updated = await db.goals.update(id, { hidden, pinned: hidden ? false : undefined });
  if (!updated) throw new ValidationError('La meta ya no existe');
}

/** Solo para el botón "Deshacer" justo después de ocultar (el propio usuario acaba de ocultarlas). */
export async function undoHideGoals(ids: number[]): Promise<void> {
  await db.transaction('rw', db.goals, async () => {
    for (const id of ids) await db.goals.update(id, { hidden: false });
  });
}

export async function setGoalPinned(id: number, pinned: boolean): Promise<void> {
  const updated = await db.goals.update(id, { pinned });
  if (!updated) throw new ValidationError('La meta ya no existe');
}

/** Orden de las metas: ancladas primero, luego el orden elegido arrastrando; las nuevas (sin posición) arriba. */
export function compareGoals(a: Goal, b: Goal): number {
  return (
    Number(!!b.pinned) - Number(!!a.pinned) ||
    (a.position ?? -Infinity) - (b.position ?? -Infinity) ||
    b.createdAt - a.createdAt
  );
}

/** Guarda el nuevo orden (ids de arriba hacia abajo) después de arrastrar. */
export async function reorderGoals(orderedIds: number[]): Promise<void> {
  if (!orderedIds.every((id) => Number.isInteger(id) && id > 0) || new Set(orderedIds).size !== orderedIds.length) {
    throw new ValidationError('Orden inválido');
  }
  await db.transaction('rw', db.goals, async () => {
    for (const [position, id] of orderedIds.entries()) await db.goals.update(id, { position });
  });
}

export interface GoalInput {
  name: string;
  description: string;
  emoji: string;
  color: string;
}

export async function createGoal(input: GoalInput & { deadline: string; projection?: boolean }): Promise<number> {
  const data = parseOrThrow(goalSchema, input);
  const deadline = parseOrThrow(deadlineSchema, input.deadline);
  const now = Date.now();
  return (await db.goals.add({ ...data, deadline, projection: !!input.projection, archived: false, createdAt: now, updatedAt: now })) as number;
}

/** Actualiza nombre, descripción, emoji, color y la proyección. La fecha límite tiene su propio flujo protegido. */
export async function updateGoal(id: number, input: GoalInput & { projection?: boolean }): Promise<void> {
  const data = parseOrThrow(goalSchema, input);
  const updated = await db.goals.update(id, { ...data, projection: !!input.projection, updatedAt: Date.now() });
  if (!updated) throw new ValidationError('La meta ya no existe');
}

/** Cambia la fecha límite. Requiere haber confirmado identidad hace poco (contraseña o biometría). */
export async function updateGoalDeadline(id: number, deadline: string): Promise<void> {
  if (!identityRecentlyConfirmed()) throw new ValidationError('Confirma tu identidad para cambiar la fecha límite');
  const value = parseOrThrow(deadlineSchema, deadline);
  const updated = await db.goals.update(id, { deadline: value, updatedAt: Date.now() });
  if (!updated) throw new ValidationError('La meta ya no existe');
}

/** Registra (o limpia) el momento en que la meta se completó. */
export async function syncGoalCompletion(id: number, completed: boolean): Promise<void> {
  const goal = await db.goals.get(id);
  if (!goal) return;
  if (completed && !goal.completedAt) await db.goals.update(id, { completedAt: Date.now() });
  if (!completed && goal.completedAt) await db.goals.update(id, { completedAt: undefined, archived: false });
}

export async function setGoalArchived(id: number, archived: boolean): Promise<void> {
  const goal = await db.goals.get(id);
  if (!goal) throw new ValidationError('La meta ya no existe');
  if (archived && !goal.completedAt) throw new ValidationError('Solo puedes archivar metas cumplidas');
  await db.goals.update(id, { archived });
}

// ---------- Papelera ----------
export const TRASH_DAYS = 30;
const TRASH_MS = TRASH_DAYS * 86_400_000;

/** Envía la meta a la papelera (con su presupuesto y movimientos). Se puede restaurar durante 30 días. */
export async function trashGoal(id: number): Promise<string | null> {
  const goal = await db.goals.get(id);
  if (!goal || goal.deletedAt) return null;
  await db.goals.update(id, { deletedAt: Date.now(), pinned: false });
  return goal.name;
}

export async function restoreFromTrash(id: number): Promise<void> {
  const updated = await db.goals.update(id, { deletedAt: undefined, updatedAt: Date.now() });
  if (!updated) throw new ValidationError('La meta ya no existe');
}

/** Borra definitivamente una meta de la papelera, con todo lo suyo. No se puede deshacer. */
export async function deleteGoalForever(id: number): Promise<void> {
  await db.transaction('rw', [db.goals, db.budgetItems, db.movements, db.challenges], async () => {
    const goal = await db.goals.get(id);
    if (!goal) return;
    if (!goal.deletedAt) throw new ValidationError('Solo se pueden borrar definitivamente metas de la papelera');
    await db.budgetItems.where('goalId').equals(id).delete();
    await db.movements.where('goalId').equals(id).delete();
    await db.challenges.where('goalId').equals(id).delete();
    await db.goals.delete(id);
  });
}

/** Elimina lo que lleva más de 30 días en la papelera. Devuelve cuántas metas se borraron. */
export async function purgeTrash(now = Date.now()): Promise<number> {
  const expired = (await db.goals.toArray()).filter((g) => g.deletedAt && now - g.deletedAt >= TRASH_MS);
  for (const g of expired) await deleteGoalForever(g.id!);
  return expired.length;
}

export function trashDaysLeft(goal: Goal, now = Date.now()): number {
  return Math.max(0, Math.ceil((goal.deletedAt! + TRASH_MS - now) / 86_400_000));
}

async function assertGoal(goalId: number): Promise<void> {
  const goal = Number.isInteger(goalId) ? await db.goals.get(goalId) : undefined;
  if (!goal || goal.deletedAt) throw new ValidationError('La meta no existe');
}

async function touchGoal(goalId: number) {
  await db.goals.update(goalId, { updatedAt: Date.now() });
}

// ---------- Presupuesto ----------
export interface BudgetInput {
  name: string;
  amount: number;
  extra: Record<string, string>;
}

async function fieldsOf(table: TableKind): Promise<FieldDef[]> {
  return db.fields.where('table').equals(table).sortBy('order');
}

export async function addBudgetItem(goalId: number, input: BudgetInput): Promise<void> {
  const data = parseOrThrow(budgetItemSchema, input);
  const extra = validateExtra(await fieldsOf('budget'), input.extra);
  await db.transaction('rw', db.goals, db.budgetItems, async () => {
    await assertGoal(goalId);
    const last = await db.budgetItems.where('goalId').equals(goalId).sortBy('order');
    const order = last.length ? last[last.length - 1].order + 1 : 0;
    await db.budgetItems.add({ goalId, ...data, extra, order, purchased: false, createdAt: Date.now() });
    await touchGoal(goalId);
  });
}

export async function updateBudgetItem(id: number, input: BudgetInput): Promise<void> {
  const data = parseOrThrow(budgetItemSchema, input);
  const fields = await fieldsOf('budget');
  const extra = validateExtra(fields, input.extra);
  await db.transaction('rw', db.goals, db.budgetItems, async () => {
    const item = await db.budgetItems.get(id);
    if (!item) throw new ValidationError('El artículo ya no existe');
    await db.budgetItems.update(id, { ...data, extra: keepHidden(item.extra, fields, extra) });
    await touchGoal(item.goalId);
  });
}

export async function setPurchased(id: number, purchased: boolean): Promise<void> {
  const updated = await db.budgetItems.update(id, { purchased });
  if (!updated) throw new ValidationError('El artículo ya no existe');
}

export async function deleteBudgetItem(id: number): Promise<BudgetItem | null> {
  return db.transaction('rw', db.budgetItems, async () => {
    const item = await db.budgetItems.get(id);
    if (item) await db.budgetItems.delete(id);
    return item ?? null;
  });
}

export async function restoreBudgetItem(item: BudgetItem): Promise<void> {
  if (!(await db.goals.get(item.goalId))) throw new ValidationError('La meta ya no existe');
  await db.budgetItems.put(item);
}

/** Total pendiente por reunir: los artículos ya comprados no cuentan. */
export function pendingTotal(items: BudgetItem[]): number {
  return items.reduce((s, i) => s + (i.purchased ? 0 : i.amount), 0);
}

// ---------- Movimientos ----------
export interface MovementInput {
  type: Movement['type'];
  concept: string;
  amount: number;
  location: string;
  date: string;
  extra: Record<string, string>;
}

export function balanceOf(movements: Movement[]): number {
  return movements.reduce((sum, m) => sum + (m.type === 'deposit' ? m.amount : -m.amount), 0);
}

async function goalBalance(goalId: number, excludeId?: number): Promise<number> {
  const list = await db.movements.where('goalId').equals(goalId).toArray();
  return balanceOf(list.filter((m) => m.id !== excludeId));
}

function prepareMovement(input: MovementInput, fields: FieldDef[]) {
  const visible = new Set(fields.filter((f) => f.visible).map((f) => f.key));
  const data = parseOrThrow(movementSchema, {
    ...input,
    location: visible.has('location') ? input.location : '',
    date: visible.has('date') && input.date ? input.date : todayISO(),
  });
  if (data.date > todayISO()) throw new ValidationError('La fecha no puede ser futura');
  return { data, extra: validateExtra(fields, input.extra) };
}

export async function addMovement(goalId: number, input: MovementInput): Promise<void> {
  const fields = await fieldsOf('movements');
  const { data, extra } = prepareMovement(input, fields);
  await db.transaction('rw', db.goals, db.movements, async () => {
    await assertGoal(goalId);
    if (data.type === 'withdrawal' && data.amount > (await goalBalance(goalId))) {
      throw new ValidationError('No puedes retirar más de lo que tienes ahorrado en esta meta');
    }
    await db.movements.add({ goalId, ...data, extra, createdAt: Date.now() });
    await touchGoal(goalId);
  });
}

export async function updateMovement(id: number, input: MovementInput): Promise<void> {
  const fields = await fieldsOf('movements');
  const { data, extra } = prepareMovement(input, fields);
  await db.transaction('rw', db.goals, db.movements, async () => {
    const current = await db.movements.get(id);
    if (!current) throw new ValidationError('El movimiento ya no existe');
    if (current.transferId) throw new ValidationError('Las transferencias no se editan: elimínala y hazla de nuevo');
    const rest = await goalBalance(current.goalId, id);
    const next = rest + (data.type === 'deposit' ? data.amount : -data.amount);
    if (next < 0) throw new ValidationError('Con este cambio el ahorro de la meta quedaría en negativo');
    await db.movements.update(id, { ...data, extra: keepHidden(current.extra, fields, extra) });
    await touchGoal(current.goalId);
  });
}

/**
 * Elimina un movimiento. Si es parte de una transferencia, elimina también la otra mitad
 * (el retiro de una meta y el ingreso de la otra van siempre juntos). Devuelve lo eliminado para "Deshacer".
 */
export async function deleteMovement(id: number): Promise<Movement[]> {
  return db.transaction('rw', db.movements, async () => {
    const current = await db.movements.get(id);
    if (!current) return [];
    const group = current.transferId ? await transferPair(current.transferId) : [current];
    const ids = new Set(group.map((m) => m.id));
    for (const m of group) {
      if (m.type !== 'deposit') continue;
      const list = await db.movements.where('goalId').equals(m.goalId).toArray();
      if (balanceOf(list.filter((x) => !ids.has(x.id))) < 0) {
        throw new ValidationError(
          current.transferId
            ? 'No puedes eliminar esta transferencia: la meta que recibió el dinero quedaría en negativo.'
            : 'No puedes eliminar este ingreso: el ahorro quedaría en negativo. Elimina primero los retiros.',
        );
      }
    }
    await db.movements.bulkDelete([...ids] as number[]);
    return group;
  });
}

export async function restoreMovement(movements: Movement[]): Promise<void> {
  await db.transaction('rw', db.goals, db.movements, async () => {
    for (const m of movements) {
      const goal = await db.goals.get(m.goalId);
      if (!goal || goal.deletedAt) throw new ValidationError('La meta ya no existe');
    }
    // Primero los ingresos, para que los retiros nunca dejen una meta en negativo.
    for (const m of [...movements].sort((a, b) => (a.type === b.type ? 0 : a.type === 'deposit' ? -1 : 1))) {
      const next = (await goalBalance(m.goalId)) + (m.type === 'deposit' ? m.amount : -m.amount);
      if (next < 0) throw new ValidationError('No se puede deshacer: el ahorro quedaría en negativo');
      await db.movements.put(m);
    }
  });
}

/**
 * Ingreso hecho por un reto (52 semanas, racha o redondeo). Va marcado con el reto para poder
 * mostrar su progreso. No exige los campos personalizados: el reto no los conoce.
 */
export async function addChallengeDeposit(
  goalId: number,
  challengeId: number,
  input: { amount: number; concept: string; location: string; date?: string },
): Promise<number> {
  const fields = await fieldsOf('movements');
  const visible = new Set(fields.filter((f) => f.visible).map((f) => f.key));
  const data = parseOrThrow(movementSchema, {
    type: 'deposit',
    concept: input.concept,
    amount: input.amount,
    location: visible.has('location') ? input.location : '',
    date: input.date || todayISO(),
  });
  if (data.date > todayISO()) throw new ValidationError('La fecha no puede ser futura');
  return db.transaction('rw', db.goals, db.movements, async () => {
    await assertGoal(goalId);
    const id = (await db.movements.add({ goalId, ...data, extra: {}, createdAt: Date.now(), challengeId })) as number;
    await touchGoal(goalId);
    return id;
  });
}

// ---------- Transferencias entre metas ----------
async function transferPair(transferId: string): Promise<Movement[]> {
  return (await db.movements.toArray()).filter((m) => m.transferId === transferId);
}

export interface TransferInput {
  fromGoalId: number;
  toGoalId: number;
  amount: number;
  location: string;
  date: string;
  note: string;
}

/** Pasa dinero de una meta a otra: un retiro en el origen y un ingreso en el destino, enlazados. */
export async function transferBetweenGoals(input: TransferInput): Promise<void> {
  if (input.fromGoalId === input.toGoalId) throw new ValidationError('Elige una meta diferente para recibir el dinero');
  const fields = await fieldsOf('movements');
  const visible = new Set(fields.filter((f) => f.visible).map((f) => f.key));
  await db.transaction('rw', db.goals, db.movements, async () => {
    const [from, to] = await Promise.all([db.goals.get(input.fromGoalId), db.goals.get(input.toGoalId)]);
    if (!from || from.deletedAt || from.hidden) throw new ValidationError('La meta de origen no existe');
    if (!to || to.deletedAt || to.hidden) throw new ValidationError('Elige la meta que recibirá el dinero');
    const note = cleanText(input.note);
    const base = (concept: string) =>
      parseOrThrow(movementSchema, {
        type: 'deposit',
        concept: (note ? `${concept} · ${note}` : concept).slice(0, 80),
        amount: input.amount,
        location: visible.has('location') ? input.location : '',
        date: input.date || todayISO(),
      });
    const out = base(`↔ Transferencia a ${to.name}`);
    const inn = base(`↔ Transferencia desde ${from.name}`);
    if (out.date > todayISO()) throw new ValidationError('La fecha no puede ser futura');
    if (out.amount > (await goalBalance(from.id!))) throw new ValidationError(`No puedes transferir más de lo que tienes en ${from.name}`);
    const transferId = crypto.randomUUID();
    const now = Date.now();
    await db.movements.add({ goalId: from.id!, ...out, type: 'withdrawal', extra: {}, createdAt: now, transferId });
    await db.movements.add({ goalId: to.id!, ...inn, type: 'deposit', extra: {}, createdAt: now, transferId });
    await db.goals.update(from.id!, { updatedAt: now });
    await db.goals.update(to.id!, { updatedAt: now });
  });
}

/** Conserva valores de campos ocultos para no perderlos al editar. */
function keepHidden(prev: ExtraValues, fields: FieldDef[], next: ExtraValues): ExtraValues {
  const merged: ExtraValues = { ...next };
  for (const f of fields) if (!f.builtin && !f.visible && prev[f.key] !== undefined) merged[f.key] = prev[f.key];
  return merged;
}

// ---------- Campos configurables ----------
export async function addField(table: TableKind, input: { label: string; type: string; required: boolean }): Promise<void> {
  const data = parseOrThrow(fieldSchema, input);
  await db.transaction('rw', db.fields, async () => {
    const list = await fieldsOf(table);
    if (list.length >= 12) throw new ValidationError('Máximo 12 campos por tabla');
    if (list.some((f) => f.label.toLowerCase() === data.label.toLowerCase())) {
      throw new ValidationError('Ya existe un campo con ese nombre');
    }
    const key = `c_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
    const order = list.length ? list[list.length - 1].order + 1 : 0;
    await db.fields.add({ table, key, ...data, builtin: false, locked: false, visible: true, order });
  });
}

export async function renameField(id: number, label: string): Promise<void> {
  const field = await db.fields.get(id);
  if (!field) throw new ValidationError('El campo ya no existe');
  const data = parseOrThrow(fieldSchema, { label, type: field.type, required: field.required });
  const list = await fieldsOf(field.table);
  if (list.some((f) => f.id !== id && f.label.toLowerCase() === data.label.toLowerCase())) {
    throw new ValidationError('Ya existe un campo con ese nombre');
  }
  await db.fields.update(id, { label: data.label });
}

export async function setFieldVisible(id: number, visible: boolean): Promise<void> {
  const field = await db.fields.get(id);
  if (!field) return;
  if (field.locked && !visible) throw new ValidationError('Este campo es necesario para los cálculos');
  await db.fields.update(id, { visible });
}

export async function moveField(id: number, direction: -1 | 1): Promise<void> {
  await db.transaction('rw', db.fields, async () => {
    const field = await db.fields.get(id);
    if (!field) return;
    const list = await fieldsOf(field.table);
    const i = list.findIndex((f) => f.id === id);
    const j = i + direction;
    if (j < 0 || j >= list.length) return;
    const other = list[j];
    await db.fields.update(field.id!, { order: other.order });
    await db.fields.update(other.id!, { order: field.order });
  });
}

export async function deleteField(id: number): Promise<void> {
  await db.transaction('rw', db.fields, db.budgetItems, db.movements, async () => {
    const field = await db.fields.get(id);
    if (!field) return;
    if (field.builtin) throw new ValidationError('Los campos base no se pueden eliminar, solo ocultar');
    const strip = (row: BudgetItem | Movement) => {
      delete row.extra[field.key];
    };
    if (field.table === 'budget') await db.budgetItems.toCollection().modify(strip);
    else await db.movements.toCollection().modify(strip);
    await db.fields.delete(id);
  });
}

export type { Goal };
