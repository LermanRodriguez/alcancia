import { z } from 'zod';
import type { ExtraValues, FieldDef, FieldType } from '../db/types';

export const MAX_AMOUNT = 999_999_999_999; // < 1 billón (12 dígitos)

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

// Caracteres de control e invisibles (incluye overrides bidi usados en ataques de suplantación).
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩﻿]/g;

export function cleanText(value: string): string {
  return value.normalize('NFC').replace(UNSAFE_CHARS, '').replace(/\s+/g, ' ').trim();
}

const text = (label: string, max: number, required = true) =>
  z
    .string({ error: `${label} no es válido` })
    .transform(cleanText)
    .pipe(
      required
        ? z.string().min(1, `${label} es obligatorio`).max(max, `${label} admite máximo ${max} caracteres`)
        : z.string().max(max, `${label} admite máximo ${max} caracteres`),
    );

const amount = (label: string) =>
  z
    .number({ error: `${label} debe ser un número` })
    .refine(Number.isFinite, `${label} debe ser un número`)
    .refine(Number.isInteger, `${label} debe ser un valor entero`)
    .refine((n) => n > 0, `${label} debe ser mayor que 0`)
    .refine((n) => n <= MAX_AMOUNT, `${label} es demasiado grande`);

export function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d && y >= 1900 && y <= 2200;
}

const isoDate = (label: string) =>
  z.string().refine(isValidISODate, `${label} no es una fecha válida`);

// ---------- Autenticación ----------
export const usernameSchema = z
  .string()
  .transform((s) => cleanText(s).toLowerCase())
  .pipe(
    z
      .string()
      .min(3, 'El usuario debe tener al menos 3 caracteres')
      .max(30, 'El usuario admite máximo 30 caracteres')
      .regex(/^[a-z0-9._-]+$/, 'El usuario solo puede tener letras, números, punto, guion y guion bajo'),
  );

export const passwordSchema = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(128, 'La contraseña admite máximo 128 caracteres')
  .regex(/[A-Za-zÁÉÍÓÚÑáéíóúñ]/, 'La contraseña debe incluir al menos una letra')
  .regex(/\d/, 'La contraseña debe incluir al menos un número')
  .refine((s) => !/\s/.test(s), 'La contraseña no puede tener espacios');

export const registerSchema = z
  .object({ username: usernameSchema, password: passwordSchema, confirm: z.string() })
  .refine((d) => d.password === d.confirm, { message: 'Las contraseñas no coinciden', path: ['confirm'] });

export const loginSchema = z.object({
  username: z.string().transform((s) => cleanText(s).toLowerCase()).pipe(z.string().min(1, 'Ingresa tu usuario').max(30)),
  password: z.string().min(1, 'Ingresa tu contraseña').max(128),
});

export const changePasswordSchema = z
  .object({ current: z.string().min(1, 'Ingresa tu contraseña actual').max(128), password: passwordSchema, confirm: z.string() })
  .refine((d) => d.password === d.confirm, { message: 'Las contraseñas no coinciden', path: ['confirm'] })
  .refine((d) => d.password !== d.current, { message: 'La nueva contraseña debe ser distinta', path: ['password'] });

// ---------- Dominio ----------
const graphemes = (s: string) => [...new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(s)].length;

export const emojiSchema = z
  .string()
  .transform((s) => s.trim())
  .pipe(
    z
      .string()
      .min(1, 'Elige un emoji')
      .max(16, 'Emoji inválido')
      .refine((s) => graphemes(s) === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s), 'Usa un solo emoji'),
  );

export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color inválido').transform((s) => s.toLowerCase());

/** Fecha límite: vacía (sin fecha) o una fecha futura de máximo 20 años. */
export const deadlineSchema = z
  .string()
  .refine((s) => s === '' || isValidISODate(s), 'La fecha límite no es válida')
  .refine((s) => s === '' || s > localToday(), 'La fecha límite debe ser posterior a hoy')
  .refine((s) => s === '' || Number(s.slice(0, 4)) <= new Date().getFullYear() + 20, 'La fecha límite es demasiado lejana');

function localToday(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export const goalSchema = z.object({
  name: text('El nombre', 60),
  description: text('La descripción', 200, false),
  emoji: emojiSchema,
  color: colorSchema,
});

export const budgetItemSchema = z.object({
  name: text('El artículo', 80),
  amount: amount('El precio'),
});

export const movementSchema = z.object({
  type: z.enum(['deposit', 'withdrawal'], { error: 'Tipo de movimiento inválido' }),
  concept: text('El concepto', 80),
  amount: amount('El valor'),
  location: text('La ubicación', 60, false),
  date: isoDate('La fecha'),
});

export const fieldSchema = z.object({
  label: text('El nombre del campo', 30),
  type: z.enum(['text', 'number', 'date'], { error: 'Tipo de campo inválido' }),
  required: z.boolean(),
});

/** Valida y limpia los valores de los campos personalizados según su definición. */
export function validateExtra(fields: FieldDef[], raw: Record<string, string>): ExtraValues {
  const result: ExtraValues = {};
  for (const f of fields) {
    if (f.builtin || !f.visible) continue;
    const value = cleanText(raw[f.key] ?? '');
    if (!value) {
      if (f.required) throw new ValidationError(`${f.label} es obligatorio`);
      continue;
    }
    result[f.key] = parseExtraValue(f.type, f.label, value);
  }
  return result;
}

function parseExtraValue(type: FieldType, label: string, value: string): string | number {
  switch (type) {
    case 'number': {
      // Formato es-CO: "1.234,5" -> 1234.5 ; "1.500.000" -> 1500000 ; "2.5" -> 2.5
      const normalized = value.includes(',')
        ? value.replace(/\./g, '').replace(',', '.')
        : /^-?\d{1,3}(\.\d{3})+$/.test(value)
          ? value.replace(/\./g, '')
          : value;
      const n = /^-?\d+(\.\d+)?$/.test(normalized) ? Number(normalized) : Number.NaN;
      if (!Number.isFinite(n) || Math.abs(n) > MAX_AMOUNT) throw new ValidationError(`${label} debe ser un número válido`);
      return n;
    }
    case 'date':
      if (!isValidISODate(value)) throw new ValidationError(`${label} no es una fecha válida`);
      return value;
    default:
      if (value.length > 120) throw new ValidationError(`${label} admite máximo 120 caracteres`);
      return value;
  }
}

/** Ejecuta un schema y lanza ValidationError con el primer mensaje legible. */
export function parseOrThrow<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const res = schema.safeParse(data);
  if (!res.success) throw new ValidationError(res.error.issues[0]?.message ?? 'Datos inválidos');
  return res.data;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ValidationError) return err.message;
  console.error(err);
  return 'Ocurrió un error inesperado. Intenta de nuevo.';
}
