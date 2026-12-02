// Recordatorio para hacer respaldo en Excel cada cierto tiempo.
import { db, getMeta, setMeta } from '../db/db';

const LAST_KEY = 'backup.lastAt';
const DAYS_KEY = 'backup.reminderDays';
const SNOOZE_KEY = 'backup.snoozeUntil';
const DAY = 86_400_000;

export const REMINDER_OPTIONS: { days: number; label: string }[] = [
  { days: 7, label: 'Cada 7 días' },
  { days: 14, label: 'Cada 14 días' },
  { days: 30, label: 'Cada 30 días' },
  { days: 0, label: 'Nunca' },
];
export const DEFAULT_REMINDER_DAYS = 14;

export async function getReminderDays(): Promise<number> {
  const v = await getMeta<number>(DAYS_KEY, DEFAULT_REMINDER_DAYS);
  return REMINDER_OPTIONS.some((o) => o.days === v) ? v : DEFAULT_REMINDER_DAYS;
}

export async function setReminderDays(days: number): Promise<void> {
  if (!REMINDER_OPTIONS.some((o) => o.days === days)) return;
  await setMeta(DAYS_KEY, days);
}

export async function getLastBackupAt(): Promise<number | null> {
  return getMeta<number | null>(LAST_KEY, null);
}

/** Se llama cada vez que se exporta el Excel (el respaldo restaurable). */
export async function markBackupDone(): Promise<void> {
  await setMeta(LAST_KEY, Date.now());
  await setMeta(SNOOZE_KEY, 0);
}

export async function snoozeReminder(days = 3): Promise<void> {
  await setMeta(SNOOZE_KEY, Date.now() + days * DAY);
}

export interface ReminderState {
  due: boolean;
  never: boolean; // nunca ha hecho respaldo
  days: number; // días desde el último respaldo (o desde que creó la cuenta)
}

/** ¿Toca recordar el respaldo? Solo si hay datos que perder. */
export async function reminderState(userId: number): Promise<ReminderState> {
  const [days, last, snooze, user, movements] = await Promise.all([
    getReminderDays(),
    getLastBackupAt(),
    getMeta<number>(SNOOZE_KEY, 0),
    db.users.get(userId),
    db.movements.count(),
  ]);
  const since = last ?? user?.createdAt ?? Date.now();
  const elapsed = Math.floor((Date.now() - since) / DAY);
  const due = days > 0 && movements > 0 && Date.now() >= snooze && elapsed >= (last ? days : Math.min(days, 3));
  return { due, never: last === null, days: elapsed };
}
