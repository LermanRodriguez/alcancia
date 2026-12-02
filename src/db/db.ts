import Dexie, { type EntityTable } from 'dexie';
import { encryptionMiddleware } from './encryption';
import type { BudgetItem, Challenge, FieldDef, Goal, MetaEntry, Movement, User } from './types';

export const DEFAULT_FIELDS: Omit<FieldDef, 'id'>[] = [
  { table: 'budget', key: 'name', label: 'Artículo', type: 'text', builtin: true, locked: true, visible: true, required: true, order: 0 },
  { table: 'budget', key: 'amount', label: 'Precio', type: 'number', builtin: true, locked: true, visible: true, required: true, order: 1 },
  { table: 'movements', key: 'concept', label: 'Concepto', type: 'text', builtin: true, locked: true, visible: true, required: true, order: 0 },
  { table: 'movements', key: 'amount', label: 'Valor', type: 'number', builtin: true, locked: true, visible: true, required: true, order: 1 },
  { table: 'movements', key: 'location', label: 'Ubicación', type: 'text', builtin: true, locked: false, visible: true, required: false, order: 2 },
  { table: 'movements', key: 'date', label: 'Fecha', type: 'date', builtin: true, locked: false, visible: true, required: false, order: 3 },
];

class AlcanciaDB extends Dexie {
  users!: EntityTable<User, 'id'>;
  goals!: EntityTable<Goal, 'id'>;
  budgetItems!: EntityTable<BudgetItem, 'id'>;
  movements!: EntityTable<Movement, 'id'>;
  fields!: EntityTable<FieldDef, 'id'>;
  meta!: EntityTable<MetaEntry, 'key'>;
  challenges!: EntityTable<Challenge, 'id'>;

  constructor() {
    super('alcancia');
    this.version(1).stores({
      users: '++id, &username',
      goals: '++id, createdAt',
      budgetItems: '++id, goalId, order',
      movements: '++id, goalId, date',
      fields: '++id, table, order, &[table+key]',
      meta: 'key',
    });
    // v2: retos de ahorro.
    this.version(2).stores({ challenges: '++id, goalId' });
    this.use(encryptionMiddleware);
    this.on('populate', (tx) => {
      tx.table('fields').bulkAdd(DEFAULT_FIELDS);
    });
  }
}

export const db = new AlcanciaDB();

/** Pide al navegador/WebView que no borre los datos por falta de espacio. */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* no soportado: se ignora */
  }
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  await db.meta.put({ key, value });
}
