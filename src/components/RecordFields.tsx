import { useEffect, useMemo, useRef, useState } from 'react';
import type { FieldDef } from '../db/types';
import { formatDate, money, todayISO } from '../lib/format';
import { cleanText } from '../lib/validation';
import { DateField } from './DateWheel';
import { Icon } from './Icon';
import { capitalizeFirst, Field, MoneyInput, TEXT_INPUT_PROPS } from './ui';

const TEXT_LIMITS: Record<string, number> = { name: 80, concept: 80, location: 60 };
const PLACEHOLDERS: Record<string, string> = {
  name: 'Ej: Cargador',
  concept: 'Ej: Ahorro semanal',
  location: 'Ej: Nequi, efectivo, alcancía',
};
const number = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });

/** Quita duplicados sin importar mayúsculas, tildes ni espacios (conserva la primera forma escrita). */
export function uniqueOptions(values: string[]): string[] {
  const seen = new Map<string, string>();
  for (const v of values) {
    const clean = cleanText(v);
    if (!clean) continue;
    const key = clean
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
    if (!seen.has(key)) seen.set(key, clean);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'es'));
}

/** Campo de texto con flechita que despliega opciones ya usadas. */
export function ComboInput({
  id,
  value,
  onChange,
  options,
  maxLength,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  maxLength: number;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const q = value.trim().toLowerCase();
  const filtered = useMemo(() => {
    const starts = options.filter((o) => o.toLowerCase().includes(q));
    return starts.length && q && !open ? starts : options;
  }, [options, q, open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  return (
    <div className="combo" ref={wrap}>
      <input
        id={id}
        {...TEXT_INPUT_PROPS}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-options`}
        onChange={(e) => onChange(capitalizeFirst(e.target.value))}
      />
      {options.length > 0 && (
        <button type="button" className={`combo-toggle ${open ? 'open' : ''}`} aria-label="Ver ubicaciones usadas" onClick={() => setOpen((o) => !o)}>
          <Icon name="down" size={18} />
        </button>
      )}
      {open && (
        <ul className="combo-list" id={`${id}-options`} role="listbox">
          {filtered.map((o) => (
            <li key={o} role="option" aria-selected={o === value}>
              <button
                type="button"
                className={o === value ? 'selected' : ''}
                onClick={() => {
                  onChange(o);
                  setOpen(false);
                }}
              >
                <Icon name="pin" size={16} /> {o}
                {o === value && <Icon name="check" size={16} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Renderiza los inputs de un registro según los campos configurados. */
export function RecordFields({
  fields,
  values,
  onChange,
  suggestions,
}: {
  fields: FieldDef[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  suggestions?: Record<string, string[]>;
}) {
  return (
    <>
      {fields
        .filter((f) => f.visible)
        .map((f, index) => (
          <Field key={f.key} label={f.required || f.locked ? f.label : `${f.label} (opcional)`}>
            {(id) => {
              const value = values[f.key] ?? '';
              if (f.builtin && f.key === 'amount') {
                return <MoneyInput id={id} value={value} onChange={(v) => onChange(f.key, v)} autoFocus={index === 0} />;
              }
              if (f.type === 'date') {
                return (
                  <DateField
                    id={id}
                    value={value}
                    onChange={(v) => onChange(f.key, v)}
                    min="2000-01-01"
                    max={f.builtin ? todayISO() : '2100-12-31'}
                    clearable={!f.required && !f.builtin}
                    title={f.label}
                  />
                );
              }
              const maxLength = f.builtin ? TEXT_LIMITS[f.key] ?? 120 : f.type === 'number' ? 20 : 120;
              const options = suggestions?.[f.key];
              if (options) {
                return (
                  <ComboInput
                    id={id}
                    value={value}
                    onChange={(v) => onChange(f.key, v)}
                    options={uniqueOptions(options)}
                    maxLength={maxLength}
                    placeholder={PLACEHOLDERS[f.key]}
                  />
                );
              }
              if (f.type === 'number') {
                return (
                  <input
                    id={id}
                    value={value}
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={maxLength}
                    autoFocus={index === 0}
                    onChange={(e) => onChange(f.key, e.target.value.replace(/[^\d.,-]/g, ''))}
                  />
                );
              }
              return (
                <input
                  id={id}
                  {...TEXT_INPUT_PROPS}
                  value={value}
                  maxLength={maxLength}
                  placeholder={PLACEHOLDERS[f.key]}
                  autoFocus={index === 0}
                  onChange={(e) => onChange(f.key, capitalizeFirst(e.target.value))}
                />
              );
            }}
          </Field>
        ))}
    </>
  );
}

/** Formatea el valor de una celda para mostrar en la tabla. */
export function displayValue(field: FieldDef, raw: unknown): string {
  if (raw === undefined || raw === null || raw === '') return '—';
  if (field.builtin && field.key === 'amount') return money(Number(raw));
  if (field.type === 'date') return formatDate(String(raw));
  if (field.type === 'number') return number.format(Number(raw));
  return String(raw);
}
