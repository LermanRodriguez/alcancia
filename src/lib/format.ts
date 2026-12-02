import { isPrivacyOn } from './privacy';

const currency = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const plain = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

export const HIDDEN_AMOUNT = '$ •••••';

/** Monto para mostrar en pantalla (respeta el modo privado). */
export function money(value: number): string {
  return isPrivacyOn() ? HIDDEN_AMOUNT : currency.format(value);
}

/** Monto real, siempre visible (exportaciones, PDF, Excel, imagen de logro). */
export function moneyReal(value: number): string {
  return currency.format(value);
}

export function signedMoney(value: number, negative: boolean): string {
  return `${negative ? '-' : '+'}${isPrivacyOn() ? HIDDEN_AMOUNT : currency.format(Math.abs(value))}`;
}

/** Agrupa los dígitos mientras el usuario escribe: "40000" -> "40.000". */
export function groupDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 13);
  return digits ? plain.format(Number(digits)) : '';
}

/** Convierte el texto del input en número entero; NaN si está vacío. */
export function parseAmount(raw: string): number {
  const digits = raw.replace(/\D/g, '');
  return digits ? Number(digits) : Number.NaN;
}

export function formatDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function todayISO(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export function percent(part: number, total: number): number {
  if (total <= 0) return part > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
}
