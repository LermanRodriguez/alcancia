// Imágenes (PNG) para los reportes de Excel y PDF: logo, emoji de metas y gráficas.
// Se dibujan con canvas (sin internet ni librerías) y siempre en tema claro, porque se ven sobre papel/blanco.
import { moneyReal } from './format';

export interface ChartImage {
  dataUrl: string; // data:image/png;base64,…
  width: number;
  height: number;
}

const FONT = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const INK = '#17201b';
const MUTED = '#6b756f';
const GRID = '#e3e7e1';
const GREEN = '#1f8a5b';
const RED = '#c2413a';
/** Paleta categórica validada (modo claro). */
export const CAT = ['#1f8a5b', '#2f7fd1', '#e0912b', '#8b5cf6', '#d1495b', '#0f9fa8'];
const OTHER = '#8a948e';

const COIN_DOLLAR =
  'M37.2 27.3c-1-1.7-2.9-2.8-5.2-2.8c-3 0-5.2 1.6-5.2 3.9c0 5.6 10.6 2.8 10.6 8.4c0 2.4-2.3 4-5.4 4c-2.4 0-4.5-1.1-5.6-2.8';
const SPARKLE = 'M50 9l1.6 4.4L56 15l-4.4 1.6L50 21l-1.6-4.4L44 15l4.4-1.6z';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.textBaseline = 'middle';
  return { c, ctx };
}

function done(c: HTMLCanvasElement): ChartImage {
  return { dataUrl: c.toDataURL('image/png'), width: c.width, height: c.height };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function compactMoney(v: number): string {
  return '$' + new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}

/** Logo de Alcancía (moneda con $ y destello). */
export function logoPng(size = 256): ChartImage {
  const { c, ctx } = canvas(size, size);
  const s = size / 64;
  ctx.scale(s, s);
  const g = ctx.createLinearGradient(0, 0, 64, 64);
  g.addColorStop(0, '#23a06a');
  g.addColorStop(1, '#17693f');
  ctx.fillStyle = g;
  roundRect(ctx, 0, 0, 64, 64, 18);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(31, 34, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(31,138,91,0.45)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(31, 34, 14.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.save();
  ctx.translate(-1, 2);
  ctx.strokeStyle = GREEN;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D('M32 21.5v21'));
  ctx.stroke(new Path2D(COIN_DOLLAR));
  ctx.restore();
  ctx.fillStyle = '#ffffff';
  ctx.fill(new Path2D(SPARKLE));
  return done(c);
}

/** Emoji de la meta dentro de un círculo de su color (para el PDF). */
export function emojiBadgePng(emoji: string, color: string, size = 160): ChartImage {
  const { c, ctx } = canvas(size, size);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hexWithAlpha(color, 0.18);
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000'; // opaco: si no, el emoji sale transparente/desteñido
  ctx.font = `${Math.round(size * 0.52)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  ctx.fillText(emoji, size / 2, size / 2 + size * 0.04);
  return done(c);
}

export function hexWithAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function title(ctx: CanvasRenderingContext2D, text: string, sub?: string) {
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = `800 34px ${FONT}`;
  ctx.fillText(text, 40, 44);
  if (sub) {
    ctx.fillStyle = MUTED;
    ctx.font = `500 22px ${FONT}`;
    ctx.fillText(sub, 40, 80);
  }
}

// ---------- Progreso por meta ----------
export interface GoalBar {
  name: string;
  emoji: string;
  color: string;
  pct: number;
  saved: number;
  total: number;
}

/** Máximo de metas por imagen: así ninguna gráfica es más alta que una página. */
export const GOALS_PER_CHART = 8;

/** Gráficas de progreso, partidas en bloques de máximo 8 metas. */
export function goalsProgressCharts(goals: GoalBar[]): ChartImage[] {
  if (goals.length <= GOALS_PER_CHART) return [goalsProgressChart(goals)];
  const parts = Math.ceil(goals.length / GOALS_PER_CHART);
  return Array.from({ length: parts }, (_, i) =>
    goalsProgressChart(goals.slice(i * GOALS_PER_CHART, (i + 1) * GOALS_PER_CHART), `${i + 1} de ${parts}`),
  );
}

export function goalsProgressChart(goals: GoalBar[], part?: string): ChartImage {
  const W = 1200;
  const ROW = 86;
  const H = 120 + Math.max(1, goals.length) * ROW + 20;
  const { c, ctx } = canvas(W, H);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  title(ctx, part ? `Progreso de tus metas (${part})` : 'Progreso de tus metas', 'Lo ahorrado frente a lo que necesitas reunir');

  if (!goals.length) {
    ctx.fillStyle = MUTED;
    ctx.font = `500 24px ${FONT}`;
    ctx.fillText('Aún no tienes metas', 40, 150);
    return done(c);
  }
  const barX = 420;
  const barW = W - barX - 150;
  goals.forEach((g, i) => {
    const y = 130 + i * ROW;
    // emoji + nombre
    ctx.textAlign = 'left';
    ctx.fillStyle = '#000000';
    ctx.font = `34px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.fillText(g.emoji, 40, y + 22);
    ctx.fillStyle = INK;
    ctx.font = `700 26px ${FONT}`;
    ctx.fillText(ellipsize(ctx, g.name, barX - 110), 92, y + 12);
    ctx.fillStyle = MUTED;
    ctx.font = `500 20px ${FONT}`;
    ctx.fillText(ellipsize(ctx, `${moneyReal(g.saved)} de ${moneyReal(g.total)}`, barX - 110), 92, y + 42);
    // barra
    ctx.fillStyle = '#eef1ec';
    roundRect(ctx, barX, y + 12, barW, 24, 12);
    ctx.fill();
    const w = Math.max(g.pct > 0 ? 24 : 0, (barW * Math.min(100, g.pct)) / 100);
    if (w > 0) {
      const grad = ctx.createLinearGradient(barX, 0, barX + w, 0);
      grad.addColorStop(0, g.color);
      grad.addColorStop(1, hexWithAlpha(g.color, 0.75));
      ctx.fillStyle = grad;
      roundRect(ctx, barX, y + 12, w, 24, 12);
      ctx.fill();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = g.pct >= 100 ? GREEN : INK;
    ctx.font = `800 28px ${FONT}`;
    ctx.fillText(g.pct >= 100 ? `${g.pct}% ✓` : `${g.pct}%`, barX + barW + 20, y + 25);
    if (i < goals.length - 1) {
      ctx.strokeStyle = GRID;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(40, y + ROW - 12);
      ctx.lineTo(W - 40, y + ROW - 12);
      ctx.stroke();
    }
  });
  return done(c);
}

// ---------- Ingresos vs retiros por mes ----------
export interface MonthBar {
  label: string;
  deposits: number;
  withdrawals: number;
}

export function monthlyChart(months: MonthBar[]): ChartImage {
  const W = 1200;
  const H = 560;
  const { c, ctx } = canvas(W, H);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  title(ctx, 'Ingresos vs. retiros', 'Por mes');
  // leyenda
  const legend = (x: number, color: string, text: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, 44, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = MUTED;
    ctx.font = `600 22px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(text, x + 18, 45);
  };
  legend(W - 330, GREEN, 'Ingresos');
  legend(W - 180, RED, 'Retiros');

  const PAD = { l: 120, r: 40, t: 120, b: 60 };
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const max = Math.max(1000, ...months.flatMap((m) => [m.deposits, m.withdrawals]));
  const step = niceStep(max / 4);
  const top = Math.ceil(max / step) * step;
  const y = (v: number) => PAD.t + innerH - (v / top) * innerH;

  ctx.font = `500 20px ${FONT}`;
  ctx.textAlign = 'right';
  for (let v = 0; v <= top + 1; v += step) {
    ctx.strokeStyle = v === 0 ? '#b9c1bb' : GRID;
    ctx.lineWidth = v === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(PAD.l, y(v));
    ctx.lineTo(W - PAD.r, y(v));
    ctx.stroke();
    ctx.fillStyle = MUTED;
    ctx.fillText(compactMoney(v), PAD.l - 14, y(v));
  }
  if (!months.length) return done(c);
  const slot = innerW / months.length;
  const barW = Math.max(8, Math.min(46, (slot - 24) / 2));
  months.forEach((m, i) => {
    const cx = PAD.l + slot * i + slot / 2;
    const bar = (x: number, v: number, color: string) => {
      if (v <= 0) return;
      const h = Math.max(3, innerH - (y(v) - PAD.t));
      ctx.fillStyle = color;
      roundRect(ctx, x, PAD.t + innerH - h, barW, h, 8);
      ctx.fill();
      ctx.fillRect(x, PAD.t + innerH - Math.min(8, h), barW, Math.min(8, h)); // base recta
    };
    bar(cx - barW - 3, m.deposits, GREEN);
    bar(cx + 3, m.withdrawals, RED);
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'center';
    ctx.font = `600 20px ${FONT}`;
    ctx.fillText(m.label, cx, H - 30);
  });
  return done(c);
}

function niceStep(raw: number): number {
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  return [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) ?? 10 * mag;
}

// ---------- Dona por ubicación ----------
export interface Slice {
  name: string;
  value: number;
}

export function locationDonut(input: Slice[]): ChartImage {
  const W = 1200;
  const H = 520;
  const { c, ctx } = canvas(W, H);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  title(ctx, '¿Dónde está tu plata?', 'Saldo actual por ubicación');

  const sorted = input.filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  const slices = sorted.length > 6 ? [...sorted.slice(0, 5), { name: 'Otras', value: sorted.slice(5).reduce((s, x) => s + x.value, 0) }] : sorted;
  const total = slices.reduce((s, x) => s + x.value, 0);
  if (!total) {
    ctx.fillStyle = MUTED;
    ctx.font = `500 24px ${FONT}`;
    ctx.fillText('Sin dinero guardado todavía', 40, 160);
    return done(c);
  }
  const cx = 250;
  const cy = 300;
  const R = 150;
  let a = -Math.PI / 2;
  slices.forEach((s, i) => {
    const sweep = (s.value / total) * Math.PI * 2;
    ctx.strokeStyle = s.name === 'Otras' && sorted.length > 6 ? OTHER : CAT[i % CAT.length];
    ctx.lineWidth = 62;
    ctx.beginPath();
    const gap = slices.length > 1 ? 0.015 : 0;
    ctx.arc(cx, cy, R, a + gap, a + sweep - gap);
    ctx.stroke();
    a += sweep;
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = MUTED;
  ctx.font = `600 22px ${FONT}`;
  ctx.fillText('Total', cx, cy - 18);
  ctx.fillStyle = INK;
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText(moneyReal(total), cx, cy + 18);

  // leyenda con montos
  ctx.textAlign = 'left';
  slices.forEach((s, i) => {
    const y = 150 + i * 58;
    ctx.fillStyle = s.name === 'Otras' && sorted.length > 6 ? OTHER : CAT[i % CAT.length];
    roundRect(ctx, 520, y - 12, 24, 24, 6);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.font = `600 26px ${FONT}`;
    ctx.fillText(ellipsize(ctx, s.name, 300), 560, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = MUTED;
    ctx.font = `600 22px ${FONT}`;
    ctx.fillText(`${Math.round((s.value / total) * 100)}%`, 960, y);
    ctx.fillStyle = INK;
    ctx.font = `700 26px ${FONT}`;
    ctx.fillText(moneyReal(s.value), W - 40, y);
    ctx.textAlign = 'left';
  });
  return done(c);
}
