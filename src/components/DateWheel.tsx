import { useEffect, useRef, useState } from 'react';
import { todayISO } from '../lib/format';
import { Icon } from './Icon';
import { WheelColumn } from './TimeWheel';
import { Modal } from './ui';

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

const pad = (n: number) => String(n).padStart(2, '0');
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1-12
const toISO = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const parse = (iso: string) => iso.split('-').map(Number) as [number, number, number];

export function longDate(iso: string): string {
  const [y, m, d] = parse(iso);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd} ${d} de ${MONTHS_LONG[m - 1]} de ${y}`;
}

/** Selector de fecha con ruedas (día / mes / año), mismo estilo que el reloj. */
export function DateWheel({ value, onChange, min, max }: { value: string; onChange: (v: string) => void; min: string; max: string }) {
  const [y, m, d] = parse(value);
  const [minY] = parse(min);
  const [maxY] = parse(max);
  const years = Array.from({ length: maxY - minY + 1 }, (_, i) => String(minY + i));
  const days = Array.from({ length: daysIn(y, m) }, (_, i) => String(i + 1));

  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);

  const update = (patch: { y?: number; m?: number; d?: number }) => {
    const [cy, cm, cd] = parse(latest.current);
    const ny = patch.y ?? cy;
    const nm = patch.m ?? cm;
    const nd = Math.min(patch.d ?? cd, daysIn(ny, nm));
    let next = toISO(ny, nm, nd);
    if (next < min) next = min;
    if (next > max) next = max;
    latest.current = next;
    onChange(next);
  };

  const [dayPart, ...rest] = longDate(value).split(' ');
  return (
    <div className="time-wheel date-wheel">
      <div className="date-wheel-display" aria-live="polite">
        <small key={dayPart}>{dayPart}</small>
        <strong key={value}>{rest.join(' ')}</strong>
      </div>
      <div className="wheels wheels-date">
        <div className="wheel-band" aria-hidden="true" />
        <WheelColumn label="Día" items={days} index={d - 1} onChange={(i) => update({ d: i + 1 })} />
        <WheelColumn label="Mes" items={MONTHS} index={m - 1} onChange={(i) => update({ m: i + 1 })} />
        <WheelColumn label="Año" items={years} index={Math.max(0, y - minY)} onChange={(i) => update({ y: minY + i })} />
      </div>
    </div>
  );
}

/** Campo de fecha: muestra la fecha y abre las ruedas en una hoja inferior. */
export function DateField({
  id,
  value,
  onChange,
  min = '2000-01-01',
  max = '2100-12-31',
  placeholder = 'Elegir fecha',
  clearable = false,
  title = 'Elige la fecha',
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  clearable?: boolean;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const today = todayISO();
  const fallback = max < today ? max : min > today ? min : today;

  return (
    <>
      <button
        id={id}
        type="button"
        className={`date-field ${value ? '' : 'is-empty'}`}
        onClick={() => {
          setDraft(value || fallback);
          setOpen(true);
        }}
      >
        <Icon name="calendar" size={18} />
        <span>{value ? longDate(value) : placeholder}</span>
      </button>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)}>
          <DateWheel value={draft} onChange={setDraft} min={min} max={max} />
          <div className="form-actions">
            {clearable && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
              >
                Quitar
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onChange(draft);
                setOpen(false);
              }}
            >
              Listo
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
