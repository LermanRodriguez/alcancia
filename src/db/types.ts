export type TableKind = 'budget' | 'movements';
export type FieldType = 'text' | 'number' | 'date';
export type ExtraValues = Record<string, string | number>;

export interface User {
  id?: number;
  username: string;
  hash: string;
  salt: string;
  iterations: number;
  createdAt: number;
  /** Sal para derivar la llave que protege la llave de datos (distinta a la del hash). */
  kekSalt?: string;
  /** Llave de datos (DEK) cifrada con la llave derivada de la contraseña: base64(iv|ct). */
  dekWrapped?: string;
}

export interface Goal {
  id?: number;
  name: string;
  description: string;
  emoji: string;
  color: string; // #rrggbb
  deadline: string; // YYYY-MM-DD o '' si no tiene
  archived: boolean;
  /** Oculta: no aparece en ningún lado (inicio, estadísticas, logros, widgets, Excel ni PDF). */
  hidden?: boolean;
  /** Anclada: aparece primero en la lista de metas. */
  pinned?: boolean;
  /** Orden elegido arrastrando (menor = más arriba). Sin valor: las metas nuevas van primero. */
  position?: number;
  /** Muestra la proyección "a este ritmo terminas el…" (cada meta la activa por separado). */
  projection?: boolean;
  /** En la papelera desde esta fecha (se borra definitivamente a los 30 días). */
  deletedAt?: number;
  completedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface BudgetItem {
  id?: number;
  goalId: number;
  name: string;
  amount: number;
  order: number;
  purchased: boolean;
  extra: ExtraValues;
  createdAt: number;
}

export type MovementType = 'deposit' | 'withdrawal';

export interface Movement {
  id?: number;
  goalId: number;
  type: MovementType;
  concept: string;
  amount: number;
  location: string;
  date: string; // YYYY-MM-DD
  extra: ExtraValues;
  createdAt: number;
  /** Une el retiro y el ingreso de una transferencia entre metas (se eliminan juntos). */
  transferId?: string;
  /** Ingreso hecho desde un reto (52 semanas, racha o redondeo). */
  challengeId?: number;
}

export type ChallengeKind = 'weeks52' | 'streak' | 'roundup';

/** Reto de ahorro. Siempre va atado a una meta: lo que se ahorra en el reto entra a esa meta. */
export interface Challenge {
  id?: number;
  kind: ChallengeKind;
  goalId: number;
  /** 52 semanas: monto de la semana 1 · Racha: mínimo por día (0 = cualquier monto) · Redondeo: múltiplo (1.000, 5.000…). */
  base: number;
  /** 52 semanas: número de semana → id del ingreso que la cumplió. */
  weeks?: Record<string, number>;
  /** Desde cuándo cuenta (YYYY-MM-DD). */
  startDate: string;
  status: 'active' | 'done';
  completedAt?: number;
  createdAt: number;
}

export interface FieldDef {
  id?: number;
  table: TableKind;
  key: string;
  label: string;
  type: FieldType;
  builtin: boolean;
  /** Campos bloqueados no se pueden ocultar ni eliminar (son necesarios para los cálculos). */
  locked: boolean;
  visible: boolean;
  required: boolean;
  order: number;
}

export interface MetaEntry {
  key: string;
  value: unknown;
}
