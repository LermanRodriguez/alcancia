import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

const ITEM_H = 44; // alto de cada opción (px)
const VISIBLE = 5; // opciones visibles (impar: la del centro es la elegida)

/** Columna giratoria tipo "disco" con efecto 3D y encaje magnético. */
export function WheelColumn({ items, index, onChange, label }: { items: string[]; index: number; onChange: (i: number) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const uid = useId();
  const [scroll, setScroll] = useState(index * ITEM_H);
  const settleTimer = useRef(0);
  const frame = useRef(0);

  // Posiciona la rueda cuando el valor cambia desde fuera.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (Math.round(el.scrollTop / ITEM_H) !== index) {
      el.scrollTo({ top: index * ITEM_H, behavior: el.scrollTop === 0 && index > 0 ? 'auto' : 'smooth' });
    }
  }, [index]);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => setScroll(el.scrollTop));
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM_H)));
      if (i !== index) onChange(i);
      navigator.vibrate?.(8); // pequeño "clic" háptico en el teléfono
    }, 110);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(Math.max(0, Math.min(items.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1))));
    }
  };

  const center = scroll / ITEM_H;

  return (
    <div
      ref={ref}
      className="wheel-col"
      role="listbox"
      aria-label={label}
      aria-activedescendant={`${uid}-${index}`}
      tabIndex={0}
      onScroll={onScroll}
      onKeyDown={onKey}
      style={{ height: ITEM_H * VISIBLE, paddingBlock: ITEM_H * Math.floor(VISIBLE / 2) }}
    >
      {items.map((item, i) => {
        const offset = i - center;
        const abs = Math.min(Math.abs(offset), 3);
        return (
          <div
            key={`${i}-${item}`}
            id={`${uid}-${i}`}
            role="option"
            aria-selected={i === index}
            className={`wheel-item ${Math.abs(offset) < 0.5 ? 'is-center' : ''}`}
            style={{
              height: ITEM_H,
              transform: `rotateX(${Math.max(-75, Math.min(75, offset * -22))}deg) scale(${1 - abs * 0.08})`,
              opacity: 1 - abs * 0.28,
            }}
            onClick={() => onChange(i)}
          >
            {item}
          </div>
        );
      })}
    </div>
  );
}

const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const PERIODS = ['a. m.', 'p. m.'];

/** Selector de hora con ruedas giratorias. value/onChange en formato 24 h "HH:MM". */
export function TimeWheel({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [h24, m] = value.split(':').map(Number);
  const pm = h24 >= 12;
  const h12 = ((h24 + 11) % 12) + 1;
  // Último valor conocido: evita que dos ruedas que se detienen a la vez se pisen entre sí.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);

  const update = (patch: { hour12?: number; minute?: number; isPm?: boolean }) => {
    const [ch, cm] = latest.current.split(':').map(Number);
    const hour12 = patch.hour12 ?? ((ch + 11) % 12) + 1;
    const minute = patch.minute ?? cm;
    const isPm = patch.isPm ?? ch >= 12;
    const next = `${String((hour12 % 12) + (isPm ? 12 : 0)).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    latest.current = next;
    onChange(next);
  };

  return (
    <div className="time-wheel">
      <div className="time-wheel-display" aria-live="polite">
        <span key={h12}>{h12}</span>
        <span className="colon">:</span>
        <span key={`m${m}`}>{String(m).padStart(2, '0')}</span>
        <small key={pm ? 'pm' : 'am'}>{pm ? 'p. m.' : 'a. m.'}</small>
      </div>
      <div className="wheels">
        <div className="wheel-band" aria-hidden="true" />
        <WheelColumn label="Hora" items={HOURS} index={h12 - 1} onChange={(i) => update({ hour12: i + 1 })} />
        <span className="wheel-sep" aria-hidden="true">
          :
        </span>
        <WheelColumn label="Minutos" items={MINUTES} index={m} onChange={(i) => update({ minute: i })} />
        <WheelColumn label="Periodo" items={PERIODS} index={pm ? 1 : 0} onChange={(i) => update({ isPm: i === 1 })} />
      </div>
    </div>
  );
}
