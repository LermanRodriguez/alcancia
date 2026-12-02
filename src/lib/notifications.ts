import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { z } from 'zod';
import { getMeta, setMeta } from '../db/db';
import { MOTIVATION_MESSAGES } from './messages';
import { parseOrThrow } from './validation';

export type Frequency = 'daily' | 'interval' | 'never';

export interface NotificationSettings {
  frequency: Frequency;
  interval: number; // cada N días (2–30)
  time: string; // HH:MM
  anchor: string; // fecha desde la que se cuentan los intervalos (YYYY-MM-DD)
}

const KEY = 'notifications.settings';
const CURSOR_KEY = 'notifications.cursor';
const CHANNEL = 'motivacion';
const BASE_ID = 1000;
const SCHEDULE_AHEAD = 30; // se programan las próximas 30 notificaciones

export const DEFAULT_NOTIFICATIONS: NotificationSettings = { frequency: 'daily', interval: 3, time: '19:00', anchor: '' };

export const notificationSchema = z.object({
  frequency: z.enum(['daily', 'interval', 'never'], { error: 'Frecuencia inválida' }),
  interval: z.number().int('El intervalo debe ser un número entero').min(2, 'El intervalo mínimo es 2 días').max(30, 'El intervalo máximo es 30 días'),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida'),
  anchor: z.string(),
});

export const notificationsSupported = () => Capacitor.isNativePlatform();

export async function getNotificationSettings(): Promise<NotificationSettings | null> {
  return getMeta<NotificationSettings | null>(KEY, null);
}

function localToday(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Guarda la configuración, pide permiso si hace falta y reprograma. Devuelve false si el permiso fue negado. */
export async function saveNotificationSettings(input: NotificationSettings): Promise<boolean> {
  const data = parseOrThrow(notificationSchema, { ...input, anchor: localToday() });
  await setMeta(KEY, data);
  if (!notificationsSupported()) return true;
  if (data.frequency !== 'never') {
    const perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') {
      await cancelAll();
      return false;
    }
  }
  await refreshNotifications();
  return true;
}

async function cancelAll() {
  const pending = await LocalNotifications.getPending();
  const ours = pending.notifications.filter((n) => n.id >= BASE_ID && n.id < BASE_ID + 500);
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
}

/** Calcula las próximas fechas de notificación según la configuración. */
export function upcomingDates(s: NotificationSettings, count: number, now = new Date()): Date[] {
  if (s.frequency === 'never') return [];
  const [hh, mm] = s.time.split(':').map(Number);
  const step = s.frequency === 'daily' ? 1 : s.interval;
  const anchor = s.anchor ? new Date(`${s.anchor}T00:00:00`) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const first = new Date(anchor);
  first.setHours(hh, mm, 0, 0);
  // Avanza hasta la primera fecha futura respetando el intervalo.
  while (first <= now) first.setDate(first.getDate() + step);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(first);
    d.setDate(d.getDate() + i * step);
    return d;
  });
}

/** Reprograma las notificaciones (se llama al abrir la app y al cambiar la configuración). */
export async function refreshNotifications(): Promise<void> {
  if (!notificationsSupported()) return;
  try {
    const settings = await getNotificationSettings();
    await cancelAll();
    if (!settings || settings.frequency === 'never') return;
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') return;

    await LocalNotifications.createChannel({
      id: CHANNEL,
      name: 'Motivación',
      description: 'Mensajes para animarte a ahorrar',
      importance: 3,
      visibility: 1,
    });

    // Recorre los mensajes en orden barajado sin repetir hasta agotarlos.
    let cursor = await getMeta<number>(CURSOR_KEY, Math.floor(Math.random() * MOTIVATION_MESSAGES.length));
    const dates = upcomingDates(settings, SCHEDULE_AHEAD);
    await LocalNotifications.schedule({
      notifications: dates.map((at, i) => {
        const message = MOTIVATION_MESSAGES[(cursor + i * 37) % MOTIVATION_MESSAGES.length];
        return {
          id: BASE_ID + i,
          title: 'Alcancía 🐷',
          body: message,
          channelId: CHANNEL,
        smallIcon: 'ic_stat_alcancia',
        iconColor: '#1F8A5B',
          schedule: { at, allowWhileIdle: true },
        };
      }),
    });
    cursor = (cursor + 1) % MOTIVATION_MESSAGES.length;
    await setMeta(CURSOR_KEY, cursor);
  } catch (err) {
    console.warn('No se pudieron programar las notificaciones', err);
  }
}

/** Envía una notificación de prueba en 5 segundos. */
export async function sendTestNotification(): Promise<void> {
  if (!notificationsSupported()) return;
  const perm = await LocalNotifications.requestPermissions();
  if (perm.display !== 'granted') throw new Error('permiso');
  await LocalNotifications.schedule({
    notifications: [
      {
        id: BASE_ID + 499,
        title: 'Alcancía 🐷',
        body: MOTIVATION_MESSAGES[Math.floor(Math.random() * MOTIVATION_MESSAGES.length)],
        channelId: CHANNEL,
        smallIcon: 'ic_stat_alcancia',
        iconColor: '#1F8A5B',
        schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true },
      },
    ],
  });
}

export function describeSchedule(s: NotificationSettings): string {
  if (s.frequency === 'never') return 'Desactivadas';
  const when = s.frequency === 'daily' ? 'Todos los días' : `Cada ${s.interval} días`;
  return `${when} a las ${formatTime(s.time)}`;
}

export function formatTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const suffix = h < 12 ? 'a. m.' : 'p. m.';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
}
