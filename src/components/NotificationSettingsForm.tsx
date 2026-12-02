import { useState, type CSSProperties } from 'react';
import { DEFAULT_NOTIFICATIONS, describeSchedule, notificationsSupported, saveNotificationSettings, type Frequency, type NotificationSettings } from '../lib/notifications';
import { Icon } from './Icon';
import { TimeWheel } from './TimeWheel';
import { Form } from './ui';

const OPTIONS: [Frequency, string][] = [
  ['daily', 'Todos los días'],
  ['interval', 'Cada N días'],
  ['never', 'Nunca'],
];

/** Configuración de notificaciones de motivación (se usa antes del registro y en Configuración). */
export function NotificationSettingsForm({
  initial,
  submitLabel,
  onSaved,
}: {
  initial?: NotificationSettings | null;
  submitLabel: string;
  onSaved: (granted: boolean) => void;
}) {
  const [s, setS] = useState<NotificationSettings>(initial ?? DEFAULT_NOTIFICATIONS);
  const set = (patch: Partial<NotificationSettings>) => setS((prev) => ({ ...prev, ...patch }));

  return (
    <Form
      submitLabel={submitLabel}
      onSubmit={async () => {
        const granted = await saveNotificationSettings(s);
        onSaved(granted);
      }}
    >
      <div
        className="segmented sliding"
        role="radiogroup"
        aria-label="Frecuencia"
        style={{ '--n': 3, '--idx': OPTIONS.findIndex(([v]) => v === s.frequency) } as CSSProperties}
      >
        {OPTIONS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={s.frequency === value}
            className={s.frequency === value ? 'on-neutral' : ''}
            onClick={() => set({ frequency: value })}
          >
            {label}
          </button>
        ))}
      </div>

      {s.frequency === 'interval' && (
        <div className="field">
          <label htmlFor="notif-interval">Cada cuántos días</label>
          <div className="stepper">
            <button type="button" className="icon-btn" aria-label="Menos días" onClick={() => set({ interval: Math.max(2, s.interval - 1) })}>
              <Icon name="minus" size={18} />
            </button>
            <input
              id="notif-interval"
              inputMode="numeric"
              value={s.interval}
              maxLength={2}
              onChange={(e) => set({ interval: Number(e.target.value.replace(/\D/g, '')) || 0 })}
            />
            <button type="button" className="icon-btn" aria-label="Más días" onClick={() => set({ interval: Math.min(30, s.interval + 1) })}>
              <Icon name="plus" size={18} />
            </button>
          </div>
        </div>
      )}

      {s.frequency !== 'never' && (
        <div className="field">
          <span className="field-label">Hora</span>
          <TimeWheel value={s.time} onChange={(time) => set({ time })} />
        </div>
      )}

      <p className="notif-preview">
        <Icon name="bell" size={18} />
        <span>
          <strong>{describeSchedule(s)}</strong>
          <small className="muted">
            {s.frequency === 'never' ? 'No recibirás mensajes.' : 'Recibirás un mensaje corto de motivación 💚'}
            {!notificationsSupported() && ' (Las notificaciones funcionan en la app del teléfono).'}
          </small>
        </span>
      </p>
    </Form>
  );
}
