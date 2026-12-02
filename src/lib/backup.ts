// Respaldo y restauración: Excel (legible + restaurable) y PDF (reporte para leer/imprimir).
import { z } from 'zod';
import { identityRecentlyConfirmed } from '../auth/identity';
import { db, getMeta, setMeta } from '../db/db';
import { visibleData } from '../db/visible';
import { balanceOf, pendingTotal } from '../db/repo';
import type { BudgetItem, Challenge, FieldDef, Goal, Movement } from '../db/types';
import { formatDate, moneyReal, percent, todayISO } from './format';
import { emojiBadgePng, goalsProgressCharts, locationDonut, logoPng, monthlyChart, type GoalBar, type MonthBar, type Slice as ReportSlice } from './reportCharts';
import { isValidISODate, MAX_AMOUNT, ValidationError } from './validation';
import { CHALLENGE_INFO, computeStreak, doneWeeks, roundupTotal, weekAmount, weeksTotal } from '../db/challenges';

const BACKUP_SHEET = 'Respaldo';
const MAGIC = 'ALCANCIA_BACKUP_V1';
const CHUNK = 30_000; // una celda de Excel admite máx. 32.767 caracteres
const UNLOCKED_KEY = 'achievements.unlocked';

interface BackupPayload {
  version: 1;
  createdAt: number;
  goals: Goal[];
  budgetItems: BudgetItem[];
  movements: Movement[];
  fields: FieldDef[];
  achievements: Record<string, number>;
  /** Retos con su progreso. Si no viene, el respaldo es solo un documento (sin retos). */
  challenges?: Challenge[];
}

export interface ExportOptions {
  /** true = respaldo completo para restaurar (con retos); false = solo el documento. */
  includeChallenges: boolean;
}

function requireIdentity() {
  if (!identityRecentlyConfirmed()) throw new ValidationError('Confirma tu identidad para continuar');
}

async function collect(opts: ExportOptions): Promise<BackupPayload> {
  // Las metas ocultas (y su presupuesto y movimientos) NO salen en el Excel ni en el PDF.
  const [{ goals, items: budgetItems, movements }, fields, achievements] = await Promise.all([
    visibleData(),
    db.fields.toArray(),
    getMeta<Record<string, number>>(UNLOCKED_KEY, {}),
  ]);
  const payload: BackupPayload = { version: 1, createdAt: Date.now(), goals, budgetItems, movements, fields, achievements };
  if (opts.includeChallenges) {
    const visible = new Set(goals.map((g) => g.id));
    payload.challenges = (await db.challenges.toArray()).filter((c) => visible.has(c.goalId));
  }
  return payload;
}

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const stripEmoji = (s: string) => s.replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}‍️]/gu, '').trim();

function summaryRows(p: BackupPayload) {
  return p.goals.map((g) => {
    const items = p.budgetItems.filter((i) => i.goalId === g.id);
    const movs = p.movements.filter((m) => m.goalId === g.id);
    const total = pendingTotal(items);
    const saved = balanceOf(movs);
    const t = totalsOf([g], items, movs);
    return { goal: g, total, saved, missing: Math.max(0, total - saved), pct: percent(saved, total), totals: t };
  });
}

/** Totales que se usan para comprobar que un respaldo está completo y exacto. */
export interface BackupTotals {
  goals: number;
  items: number;
  movements: number;
  depositCount: number;
  withdrawalCount: number;
  deposits: number;
  withdrawals: number;
}

export function totalsOf(goals: unknown[], items: unknown[], movements: Pick<Movement, 'type' | 'amount'>[]): BackupTotals {
  const dep = movements.filter((m) => m.type === 'deposit');
  const wd = movements.filter((m) => m.type === 'withdrawal');
  return {
    goals: goals.length,
    items: items.length,
    movements: movements.length,
    depositCount: dep.length,
    withdrawalCount: wd.length,
    deposits: dep.reduce((s, m) => s + m.amount, 0),
    withdrawals: wd.reduce((s, m) => s + m.amount, 0),
  };
}

function sameTotals(a: BackupTotals, b: BackupTotals): boolean {
  return (Object.keys(a) as (keyof BackupTotals)[]).every((k) => a[k] === b[k]);
}

async function currentTotals(): Promise<BackupTotals> {
  const { goals, items, movements } = await visibleData();
  return totalsOf(goals, items, movements);
}

// ---------- Datos para gráficas (compartidos por Excel y PDF) ----------
const MONTH_NAMES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function chartData(p: BackupPayload) {
  const rows = summaryRows(p);
  const goalBars: GoalBar[] = rows.map((r) => ({
    name: r.goal.name,
    emoji: r.goal.emoji,
    color: r.goal.color,
    pct: r.pct,
    saved: r.saved,
    total: r.total,
  }));
  const byMonth = new Map<string, MonthBar>();
  for (const m of [...p.movements].sort((a, b) => a.date.localeCompare(b.date))) {
    const key = m.date.slice(0, 7);
    const label = `${MONTH_NAMES[Number(m.date.slice(5, 7)) - 1]} ${m.date.slice(2, 4)}`;
    const g = byMonth.get(key) ?? { label, deposits: 0, withdrawals: 0 };
    if (m.type === 'deposit') g.deposits += m.amount;
    else g.withdrawals += m.amount;
    byMonth.set(key, g);
  }
  const months = [...byMonth.values()].slice(-12);
  const locMap = new Map<string, ReportSlice>();
  for (const m of p.movements) {
    const name = m.location.trim() || 'Sin ubicación';
    const key = name.toLowerCase();
    const e = locMap.get(key) ?? { name, value: 0 };
    e.value += m.type === 'deposit' ? m.amount : -m.amount;
    locMap.set(key, e);
  }
  return { rows, goalBars, months, slices: [...locMap.values()] };
}

/** Resumen legible de cada reto (para la hoja "Retos" del Excel y la sección del PDF). */
function challengeRows(p: BackupPayload) {
  const goalById = new Map(p.goals.map((g) => [g.id, g]));
  return (p.challenges ?? []).map((c) => {
    const goal = goalById.get(c.goalId);
    const movs = p.movements.filter((m) => m.goalId === c.goalId);
    const info = CHALLENGE_INFO[c.kind];
    let progress: string;
    let saved: number;
    if (c.kind === 'weeks52') {
      const done = doneWeeks(c, movs);
      saved = done.reduce((s, w) => s + weekAmount(c, w), 0);
      progress = `${done.length} de 52 semanas · meta del reto ${moneyReal(weeksTotal(c))} (semana 1: ${moneyReal(c.base)})`;
    } else if (c.kind === 'streak') {
      const s = computeStreak(c, movs);
      // Todo lo que se ingresó a la meta desde que empezó la racha (las transferencias no cuentan).
      saved = movs.filter((m) => m.type === 'deposit' && !m.transferId && m.date >= c.startDate).reduce((t, m) => t + m.amount, 0);
      progress = `Racha actual: ${s.current} días · récord: ${s.best} · mínimo ${c.base ? moneyReal(c.base) : 'libre'}`;
    } else {
      const r = roundupTotal(c, movs);
      saved = r.amount;
      progress = `${r.count} ${r.count === 1 ? 'redondeo' : 'redondeos'} a múltiplos de ${moneyReal(c.base)}`;
    }
    return {
      title: `${stripEmoji(info.emoji)}${info.title}`,
      goal: goal ? stripEmoji(goal.name) || goal.name : '—',
      progress,
      saved,
      start: formatDate(c.startDate),
      status: c.status === 'done' ? 'Completado' : 'En curso',
    };
  });
}

// ---------- Excel ----------
const ARGB = (hex: string) => 'FF' + hex.replace('#', '').toUpperCase();
const MONEY_FMT = '"$" #,##0;[Red]-"$" #,##0';
const C = {
  green: 'FF1F8A5B',
  greenDark: 'FF17693F',
  greenSoft: 'FFDFF3E7',
  red: 'FFC2413A',
  redSoft: 'FFFBE7E5',
  ink: 'FF17201B',
  muted: 'FF6B756F',
  zebra: 'FFF5F7F4',
  border: 'FFE3E7E1',
  white: 'FFFFFFFF',
};

export async function exportExcel(opts: ExportOptions): Promise<Blob> {
  requireIdentity();
  return buildExcel(await collect(opts));
}

/**
 * Respaldo automático: siempre completo (con retos). La "huella" permite saber si algo cambió
 * desde el último respaldo para no crear copias repetidas.
 */
export async function prepareAutoBackup(): Promise<{ fingerprint: string; build: () => Promise<Blob> }> {
  const p = await collect({ includeChallenges: true });
  const fingerprint = await sha256(JSON.stringify({ ...p, createdAt: 0 }));
  return { fingerprint, build: () => buildExcel(p) };
}

/** Arma el Excel con diseño + la hoja oculta de respaldo, y lo verifica antes de entregarlo. */
async function buildExcel(p: BackupPayload): Promise<Blob> {
  const [{ default: ExcelJS }, XLSX] = await Promise.all([import('exceljs'), import('xlsx')]);
  const { rows, goalBars, months, slices } = chartData(p);
  const all = totalsOf(p.goals, p.budgetItems, p.movements);
  const goalById = new Map(p.goals.map((g) => [g.id, g]));
  const extraBudget = p.fields.filter((f) => f.table === 'budget' && !f.builtin);
  const extraMov = p.fields.filter((f) => f.table === 'movements' && !f.builtin);
  const generated = new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeStyle: 'short' }).format(new Date());

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Alcancía';
  wb.created = new Date();
  const img = (c: { dataUrl: string }) => wb.addImage({ base64: c.dataUrl, extension: 'png' });
  const logo = img(logoPng(256));

  const thinBorder = { style: 'thin' as const, color: { argb: C.border } };
  const box = { top: thinBorder, left: thinBorder, bottom: thinBorder, right: thinBorder };

  /** Encabezado verde con logo, título y subtítulo. */
  const banner = (ws: import('exceljs').Worksheet, lastCol: string, titleText: string, subtitle: string) => {
    for (let r = 1; r <= 4; r++) ws.getRow(r).height = r === 1 || r === 4 ? 10 : 30;
    ws.mergeCells(`A1:${lastCol}4`);
    const cell = ws.getCell('A1');
    cell.fill = {
      type: 'gradient',
      gradient: 'angle',
      degree: 0,
      stops: [
        { position: 0, color: { argb: 'FF23A06A' } },
        { position: 1, color: { argb: C.greenDark } },
      ],
    };
    cell.value = {
      richText: [
        { text: `${titleText}\n`, font: { bold: true, size: 20, color: { argb: C.white }, name: 'Calibri' } },
        { text: subtitle, font: { size: 11, color: { argb: 'FFDFF3E7' }, name: 'Calibri' } },
      ],
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 9, wrapText: true };
    ws.addImage(logo, { tl: { col: 0.25, row: 0.35 }, ext: { width: 62, height: 62 } });
  };

  /** Encabezado de tabla (verde, texto blanco) con filtro y fila congelada. */
  const tableHeader = (ws: import('exceljs').Worksheet, rowNum: number, headers: string[], color = C.green) => {
    const row = ws.getRow(rowNum);
    headers.forEach((h, i) => {
      const cell = row.getCell(i + 1);
      cell.value = h;
      cell.font = { bold: true, color: { argb: C.white } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = box;
    });
    row.height = 26;
  };

  const zebra = (row: import('exceljs').Row, cols: number, index: number) => {
    for (let c = 1; c <= cols; c++) {
      const cell = row.getCell(c);
      cell.border = box;
      if (index % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.zebra } };
      cell.alignment = { vertical: 'middle', ...(cell.alignment ?? {}) };
    }
    row.height = 22;
  };

  // ===== Hoja 1: Resumen (tablero) =====
  const ws = wb.addWorksheet('Resumen', { views: [{ showGridLines: false }], properties: { tabColor: { argb: C.green } } });
  ws.columns = [{ width: 30 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 13 }, { width: 16 }, { width: 16 }, { width: 13 }, { width: 14 }];
  banner(ws, 'I', 'Alcancía · Reporte de ahorros', `Generado el ${generated}`);

  // Tarjetas de totales (filas 6-8)
  const cards: [string, number | string, string, string][] = [
    ['TOTAL INGRESADO', all.deposits, C.green, C.greenSoft],
    ['TOTAL RETIRADO', all.withdrawals, C.red, C.redSoft],
    ['AHORRO ACTUAL', all.deposits - all.withdrawals, C.ink, 'FFEEF1EC'],
    ['MOVIMIENTOS', `${all.movements}  (${all.depositCount} ingresos · ${all.withdrawalCount} retiros)`, C.ink, 'FFEEF1EC'],
  ];
  const cardCols = [['A', 'B'], ['C', 'D'], ['E', 'G'], ['H', 'I']];
  ws.getRow(6).height = 20;
  ws.getRow(7).height = 34;
  cards.forEach(([label, value, color, bg], i) => {
    const [a, b] = cardCols[i];
    ws.mergeCells(`${a}6:${b}6`);
    ws.mergeCells(`${a}7:${b}7`);
    const l = ws.getCell(`${a}6`);
    const v = ws.getCell(`${a}7`);
    l.value = label;
    l.font = { bold: true, size: 9, color: { argb: C.muted } };
    v.value = value;
    v.font = { bold: true, size: typeof value === 'number' ? 18 : 12, color: { argb: color } };
    if (typeof value === 'number') v.numFmt = MONEY_FMT;
    for (const cell of [l, v]) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    }
  });

  // Tabla de metas (desde la fila 10)
  const headRow = 10;
  ws.getCell(`A${headRow - 1}`).value = 'Tus metas';
  ws.getCell(`A${headRow - 1}`).font = { bold: true, size: 14, color: { argb: C.ink } };
  tableHeader(ws, headRow, ['Meta', 'Total a reunir', 'Reunido', 'Faltan', 'Progreso', 'Total ingresado', 'Total retirado', 'Movimientos', 'Estado']);
  rows.forEach((r, i) => {
    const row = ws.getRow(headRow + 1 + i);
    row.values = [
      `${r.goal.emoji} ${r.goal.name}`,
      r.total,
      r.saved,
      r.missing,
      r.pct / 100,
      r.totals.deposits,
      r.totals.withdrawals,
      r.totals.movements,
      r.goal.archived ? 'Archivada' : r.pct >= 100 && r.total > 0 ? 'Cumplida 🎉' : 'En progreso',
    ];
    zebra(row, 9, i);
    [2, 3, 4, 6, 7].forEach((c) => (row.getCell(c).numFmt = MONEY_FMT));
    row.getCell(5).numFmt = '0%';
    row.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(8).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' };
    // Franja del color de la meta
    row.getCell(1).border = { ...box, left: { style: 'thick', color: { argb: ARGB(r.goal.color) } } };
    row.getCell(1).font = { bold: true };
    row.getCell(3).font = { color: { argb: C.green }, bold: true };
    row.getCell(4).font = { color: { argb: r.missing > 0 ? C.red : C.green } };
    row.getCell(9).font = { color: { argb: r.pct >= 100 && r.total > 0 ? C.green : C.muted }, bold: r.pct >= 100 };
  });
  const lastGoalRow = headRow + rows.length;
  if (rows.length) {
    // Barra de progreso dentro de la celda
    ws.addConditionalFormatting({
      ref: `E${headRow + 1}:E${lastGoalRow}`,
      rules: [
        {
          type: 'dataBar',
          priority: 1,
          cfvo: [
            { type: 'num', value: 0 },
            { type: 'num', value: 1 },
          ],
          color: { argb: 'FF3DBD85' },
          gradient: true,
        } as unknown as import('exceljs').ConditionalFormattingRule,
      ],
    });
  }
  // Fila TOTAL
  const totalRow = ws.getRow(lastGoalRow + 1);
  totalRow.values = [
    'TOTAL',
    rows.reduce((s, r) => s + r.total, 0),
    rows.reduce((s, r) => s + r.saved, 0),
    rows.reduce((s, r) => s + r.missing, 0),
    '',
    all.deposits,
    all.withdrawals,
    all.movements,
    `${all.goals} metas`,
  ];
  for (let c = 1; c <= 9; c++) {
    const cell = totalRow.getCell(c);
    cell.font = { bold: true, color: { argb: C.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.ink } };
    cell.border = box;
    cell.alignment = { vertical: 'middle', horizontal: c === 1 ? 'left' : 'center' };
  }
  [2, 3, 4, 6, 7].forEach((c) => (totalRow.getCell(c).numFmt = MONEY_FMT));
  totalRow.height = 24;

  // Gráficas (imágenes) debajo de la tabla.
  // Al imprimir o ver el Excel por páginas (visores del teléfono, "Guardar como PDF"), ninguna gráfica
  // debe quedar partida: se pone un salto de página ANTES de cada bloque de gráficas.
  let chartRow = lastGoalRow + 3;
  const ROW_PX = 20; // alto por defecto de una fila (15 pt)
  const placeChart = (chart: { dataUrl: string; width: number; height: number }, pageBreakBefore: boolean) => {
    if (pageBreakBefore) {
      ws.getRow(chartRow).addPageBreak(); // salto después de la fila anterior a la imagen
      chartRow += 1;
    }
    const width = 900;
    const height = Math.round((chart.height / chart.width) * width);
    ws.addImage(img(chart), { tl: { col: 0, row: chartRow }, ext: { width, height } });
    chartRow += Math.ceil(height / ROW_PX) + 2;
  };
  // Cada bloque de progreso (máx. 8 metas) en su propia página; "ingresos vs retiros" y la dona juntas.
  goalsProgressCharts(goalBars).forEach((chart) => placeChart(chart, true));
  placeChart(monthlyChart(months), true);
  placeChart(locationDonut(slices), false);

  // Impresión / vista por páginas: A4 vertical, ajustado al ancho, encabezado de la tabla repetido.
  const printSetup = (sheet: import('exceljs').Worksheet, titlesRow?: string) => {
    sheet.pageSetup = {
      ...sheet.pageSetup,
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.25 },
      ...(titlesRow ? { printTitlesRow: titlesRow } : {}),
    };
    sheet.headerFooter = { oddFooter: '&L&8Alcancía&R&8Página &P de &N' };
  };
  printSetup(ws); // en el resumen no se repite el encabezado (las páginas siguientes son gráficas)

  // ===== Hoja 2: Presupuesto =====
  const wsB = wb.addWorksheet('Presupuesto', { views: [{ state: 'frozen', ySplit: 5, showGridLines: false }], properties: { tabColor: { argb: 'FF2F7FD1' } } });
  const budgetHeaders = ['Meta', 'Artículo', 'Precio', 'Comprado', ...extraBudget.map((f) => f.label)];
  wsB.columns = budgetHeaders.map((_, i) => ({ width: [30, 30, 16, 12][i] ?? 18 }));
  banner(wsB, String.fromCharCode(64 + Math.max(4, budgetHeaders.length)), 'Presupuesto', 'Lo que necesitas comprar en cada meta');
  tableHeader(wsB, 5, budgetHeaders, 'FF2F7FD1');
  const items = [...p.budgetItems].sort((a, b) => a.goalId - b.goalId || a.order - b.order);
  items.forEach((it, i) => {
    const g = goalById.get(it.goalId);
    const row = wsB.getRow(6 + i);
    row.values = [`${g?.emoji ?? ''} ${g?.name ?? ''}`, it.name, it.amount, it.purchased ? '✓ Sí' : 'No', ...extraBudget.map((f) => it.extra[f.key] ?? '')];
    zebra(row, budgetHeaders.length, i);
    row.getCell(3).numFmt = MONEY_FMT;
    row.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };
    if (it.purchased) {
      row.getCell(2).font = { strike: true, color: { argb: C.muted } };
      row.getCell(4).font = { bold: true, color: { argb: C.green } };
    }
    if (g) row.getCell(1).border = { ...box, left: { style: 'thick', color: { argb: ARGB(g.color) } } };
  });
  if (items.length) wsB.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + items.length, column: budgetHeaders.length } };
  printSetup(wsB, '5:5');

  // ===== Hoja 3: Movimientos =====
  const wsM = wb.addWorksheet('Movimientos', { views: [{ state: 'frozen', ySplit: 5, showGridLines: false }], properties: { tabColor: { argb: 'FFE0912B' } } });
  const movHeaders = ['Meta', 'Fecha', 'Tipo', 'Concepto', 'Valor', 'Ubicación', 'Saldo de la meta', ...extraMov.map((f) => f.label)];
  wsM.columns = movHeaders.map((_, i) => ({ width: [28, 13, 12, 30, 16, 18, 18][i] ?? 18 }));
  banner(wsM, String.fromCharCode(64 + movHeaders.length), 'Movimientos', `${all.movements} movimientos · ${all.depositCount} ingresos · ${all.withdrawalCount} retiros`);
  tableHeader(wsM, 5, movHeaders, 'FFE0912B');
  const running = new Map<number, number>();
  const movs = [...p.movements].sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date.localeCompare(b.date)));
  movs.forEach((m, i) => {
    const g = goalById.get(m.goalId);
    const bal = (running.get(m.goalId) ?? 0) + (m.type === 'deposit' ? m.amount : -m.amount);
    running.set(m.goalId, bal);
    const [y, mo, d] = m.date.split('-').map(Number);
    const row = wsM.getRow(6 + i);
    row.values = [
      `${g?.emoji ?? ''} ${g?.name ?? ''}`,
      new Date(Date.UTC(y, mo - 1, d)),
      m.type === 'deposit' ? '▲ Ingreso' : '▼ Retiro',
      m.concept,
      m.type === 'deposit' ? m.amount : -m.amount,
      m.location,
      bal,
      ...extraMov.map((f) => m.extra[f.key] ?? ''),
    ];
    zebra(row, movHeaders.length, i);
    row.getCell(2).numFmt = 'dd/mm/yyyy';
    row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(5).numFmt = '+"$" #,##0;-"$" #,##0';
    row.getCell(7).numFmt = MONEY_FMT;
    const isIn = m.type === 'deposit';
    for (const c of [3, 5]) {
      const cell = row.getCell(c);
      cell.font = { bold: true, color: { argb: isIn ? C.green : C.red } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isIn ? C.greenSoft : C.redSoft } };
    }
    row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
    if (g) row.getCell(1).border = { ...box, left: { style: 'thick', color: { argb: ARGB(g.color) } } };
  });
  if (movs.length) wsM.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + movs.length, column: movHeaders.length } };
  printSetup(wsM, '5:5');

  // ===== Retos (solo si el usuario eligió incluirlos) =====
  const challengeList = challengeRows(p);
  if (challengeList.length) {
    const wsC = wb.addWorksheet('Retos', { properties: { tabColor: { argb: C.green } }, views: [{ state: 'frozen', ySplit: 1 }] });
    wsC.columns = [
      { header: 'Reto', width: 18 },
      { header: 'Meta', width: 26 },
      { header: 'Progreso', width: 44 },
      { header: 'Ahorrado en el reto', width: 20 },
      { header: 'Inicio', width: 13 },
      { header: 'Estado', width: 14 },
    ];
    const head = wsC.getRow(1);
    head.height = 24;
    head.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: C.white } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.green } };
      cell.alignment = { vertical: 'middle' };
    });
    challengeList.forEach((r, i) => {
      const row = wsC.addRow([r.title, r.goal, r.progress, r.saved, r.start, r.status]);
      row.getCell(4).numFmt = MONEY_FMT;
      row.getCell(4).font = { bold: true, color: { argb: C.green } };
      if (i % 2) row.eachCell((cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.zebra } }));
    });
    printSetup(wsC, '1:1');
  }

  // ===== Hoja técnica de respaldo (oculta) =====
  // Mismo formato de siempre para que la app pueda restaurar: A1 = firma, A2 = SHA-256, A3… = JSON en trozos.
  const json = JSON.stringify(p);
  const wsR = wb.addWorksheet(BACKUP_SHEET, { state: 'hidden' });
  wsR.getCell('A1').value = MAGIC;
  wsR.getCell('A2').value = await sha256(json);
  let r = 3;
  for (let i = 0; i < json.length; i += CHUNK) wsR.getCell(`A${r++}`).value = json.slice(i, i + CHUNK);

  const out = new Uint8Array(await wb.xlsx.writeBuffer());

  // Autoverificación: se relee el archivo recién generado (con el mismo lector que usa "Restaurar")
  // y se compara con la base de datos. Si falta o sobra un solo movimiento o peso, no se entrega.
  const check = XLSX.read(out, { type: 'array' });
  const rowsBack = XLSX.utils.sheet_to_json<string[]>(check.Sheets[BACKUP_SHEET], { header: 1, raw: true });
  const jsonBack = rowsBack
    .slice(2)
    .map((row) => String(row?.[0] ?? ''))
    .join('');
  const parsedBack = JSON.parse(jsonBack) as BackupPayload;
  if (
    rowsBack[0]?.[0] !== MAGIC ||
    jsonBack !== json ||
    String(rowsBack[1]?.[0]) !== (await sha256(json)) ||
    !sameTotals(totalsOf(parsedBack.goals, parsedBack.budgetItems, parsedBack.movements), all)
  ) {
    throw new ValidationError('El respaldo no pasó la verificación. Intenta exportar de nuevo.');
  }
  if (!sameTotals(all, await currentTotals())) {
    throw new ValidationError('Los datos cambiaron mientras se exportaba. Intenta de nuevo.');
  }
  return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- Restaurar desde Excel ----------
const text = (max: number) => z.string().max(max);
const amount = z.number().int().min(1).max(MAX_AMOUNT);
const id = z.number().int().positive();
const extra = z.record(z.string().regex(/^c_[a-z0-9]{1,16}$/), z.union([z.string().max(120), z.number().finite()]));
const isoDate = z.string().refine(isValidISODate);

const payloadSchema = z.object({
  version: z.literal(1),
  createdAt: z.number(),
  goals: z
    .array(
      z.object({
        id,
        name: text(60).min(1),
        description: text(200),
        emoji: text(16),
        color: z.string().regex(/^#[0-9a-f]{6}$/i),
        deadline: z.union([z.literal(''), isoDate]),
        archived: z.boolean(),
        pinned: z.boolean().default(false),
        hidden: z.boolean().default(false),
        position: z.number().int().min(0).max(100_000).optional(),
        projection: z.boolean().default(false),
        completedAt: z.number().optional(),
        createdAt: z.number(),
        updatedAt: z.number(),
      }),
    )
    .max(500),
  budgetItems: z
    .array(z.object({ id, goalId: id, name: text(80).min(1), amount, order: z.number().int(), purchased: z.boolean().default(false), extra, createdAt: z.number() }))
    .max(20_000),
  movements: z
    .array(
      z.object({
        id,
        goalId: id,
        type: z.enum(['deposit', 'withdrawal']),
        concept: text(80).min(1),
        amount,
        location: text(60),
        date: isoDate,
        extra,
        createdAt: z.number(),
        transferId: z.string().regex(/^[a-z0-9-]{8,40}$/).optional(),
        challengeId: id.optional(),
      }),
    )
    .max(100_000),
  fields: z
    .array(
      z.object({
        id,
        table: z.enum(['budget', 'movements']),
        key: z.string().regex(/^([a-z]+|c_[a-z0-9]{1,16})$/),
        label: text(30).min(1),
        type: z.enum(['text', 'number', 'date']),
        builtin: z.boolean(),
        locked: z.boolean(),
        visible: z.boolean(),
        required: z.boolean(),
        order: z.number().int(),
      }),
    )
    .max(24),
  achievements: z.record(z.string().max(40), z.number()).default({}),
  // Opcional: los Excel "solo documento" (o de versiones anteriores) no traen retos.
  challenges: z
    .array(
      z.object({
        id,
        kind: z.enum(['weeks52', 'streak', 'roundup']),
        goalId: id,
        base: z.number().int().min(0).max(MAX_AMOUNT),
        weeks: z.record(z.string().regex(/^([1-9]|[1-4]\d|5[0-2])$/), id).optional(),
        startDate: isoDate,
        status: z.enum(['active', 'done']),
        completedAt: z.number().optional(),
        createdAt: z.number(),
      }),
    )
    .max(200)
    .optional(),
});

export interface RestorePreview {
  goals: number;
  movements: number;
  createdAt: number;
  totals: BackupTotals;
  /** Retos que trae el respaldo; null = el Excel no incluye retos (solo documento). */
  challenges: number | null;
  /** Restaura y verifica que la base de datos quedó exactamente igual al respaldo. */
  apply: () => Promise<BackupTotals>;
}

/** Lee y valida un respaldo de Excel. No modifica nada hasta llamar a apply(). */
export async function readExcelBackup(file: File): Promise<RestorePreview> {
  if (file.size > 25 * 1024 * 1024) throw new ValidationError('El archivo es demasiado grande');
  if (file.size < 100) throw new ValidationError('El archivo está vacío o incompleto');
  // No se confía en el nombre: WhatsApp, Drive o el correo a veces lo renombran o le quitan la extensión.
  // Un .xlsx real es un ZIP: siempre empieza con la firma "PK\x03\x04".
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (!(head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04)) {
    throw new ValidationError('Selecciona el archivo de Excel (.xlsx) que exportaste desde Alcancía');
  }
  const XLSX = await import('xlsx');
  let wb;
  try {
    wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellFormula: false, cellHTML: false });
  } catch {
    throw new ValidationError('No se pudo leer el archivo de Excel');
  }
  const sheet = wb.Sheets[BACKUP_SHEET];
  if (!sheet) throw new ValidationError('Este Excel no contiene un respaldo de Alcancía');
  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: true });
  if (rows[0]?.[0] !== MAGIC) throw new ValidationError('El respaldo no es compatible');
  const checksum = String(rows[1]?.[0] ?? '');
  const json = rows
    .slice(2)
    .map((r) => String(r?.[0] ?? ''))
    .join('');
  if ((await sha256(json)) !== checksum) throw new ValidationError('El respaldo está dañado o fue modificado');

  let parsed: z.infer<typeof payloadSchema>;
  try {
    parsed = payloadSchema.parse(JSON.parse(json));
  } catch {
    throw new ValidationError('El respaldo contiene datos inválidos');
  }
  const goalIds = new Set(parsed.goals.map((g) => g.id));
  if ([...parsed.budgetItems, ...parsed.movements].some((r) => !goalIds.has(r.goalId))) {
    throw new ValidationError('El respaldo tiene registros sin meta');
  }
  const unique = (list: { id: number }[]) => new Set(list.map((r) => r.id)).size === list.length;
  if (![parsed.goals, parsed.budgetItems, parsed.movements, parsed.fields, parsed.challenges ?? []].every(unique)) {
    throw new ValidationError('El respaldo tiene registros repetidos');
  }
  const challenges = parsed.challenges;
  if (challenges?.some((c) => !goalIds.has(c.goalId))) throw new ValidationError('El respaldo tiene retos sin meta');
  // Ingresos de retos que ya no existan en el respaldo: se sueltan del reto (el dinero se conserva).
  const challengeIds = new Set((challenges ?? []).map((c) => c.id));
  for (const m of parsed.movements) if (m.challengeId && !challengeIds.has(m.challengeId)) delete m.challengeId;
  const expected = totalsOf(parsed.goals, parsed.budgetItems, parsed.movements);

  return {
    goals: parsed.goals.length,
    movements: parsed.movements.length,
    createdAt: parsed.createdAt,
    totals: expected,
    challenges: challenges ? challenges.length : null,
    apply: async () => {
      requireIdentity();
      await db.transaction('rw', [db.goals, db.budgetItems, db.movements, db.fields, db.meta, db.challenges], async () => {
        await Promise.all([db.goals.clear(), db.budgetItems.clear(), db.movements.clear(), db.fields.clear(), db.challenges.clear()]);
        await db.goals.bulkAdd(parsed.goals as Goal[]);
        await db.budgetItems.bulkAdd(parsed.budgetItems as BudgetItem[]);
        await db.movements.bulkAdd(parsed.movements as Movement[]);
        await db.fields.bulkAdd(parsed.fields as FieldDef[]);
        if (challenges) await db.challenges.bulkAdd(challenges as Challenge[]); // con su progreso (semanas, racha…)
        await setMeta(UNLOCKED_KEY, parsed.achievements);
      });
      if (challenges && (await db.challenges.count()) !== challenges.length) {
        throw new ValidationError('Los retos no se restauraron completos. Vuelve a intentarlo.');
      }
      // Verificación final: la base de datos debe quedar exactamente igual al respaldo.
      const after = await currentTotals();
      if (!sameTotals(after, expected)) {
        throw new ValidationError(
          `La restauración no coincide con el respaldo (se esperaban ${expected.movements} movimientos y quedaron ${after.movements}). Vuelve a intentarlo.`,
        );
      }
      return after;
    },
  };
}

// ---------- PDF ----------
type RGB = [number, number, number];
const hexRgb = (hex: string): RGB => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mixRgb = (a: RGB, b: RGB, t: number): RGB => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as RGB;

export async function exportPDF(username: string, opts: ExportOptions): Promise<Blob> {
  requireIdentity();
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const p = await collect(opts);
  const { rows, goalBars, months, slices } = chartData(p);
  const all = totalsOf(p.goals, p.budgetItems, p.movements);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 36; // margen
  const GREEN: RGB = [31, 138, 91];
  const DARK: RGB = [23, 105, 63];
  const INK: RGB = [23, 32, 27];
  const MUTED: RGB = [107, 117, 111];
  const RED: RGB = [194, 65, 58];
  const now = new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeStyle: 'short' }).format(new Date());
  type DocWithTable = typeof doc & { lastAutoTable?: { finalY: number } };
  const lastY = () => (doc as DocWithTable).lastAutoTable?.finalY ?? 140;
  const logo = logoPng(192).dataUrl;

  /** Franja con degradado horizontal (jsPDF no tiene degradados: se dibujan tiras finas). */
  const gradientBand = (y: number, h: number, from: RGB, to: RGB) => {
    const steps = 60;
    for (let i = 0; i < steps; i++) {
      doc.setFillColor(...mixRgb(from, to, i / (steps - 1)));
      doc.rect((W / steps) * i, y, W / steps + 1, h, 'F');
    }
  };

  const image = (dataUrl: string, srcW: number, srcH: number, x: number, y: number, w: number) => {
    const h = (srcH / srcW) * w;
    doc.addImage(dataUrl, 'PNG', x, y, w, h, undefined, 'FAST');
    return h;
  };

  // ===== Portada / resumen =====
  gradientBand(0, 132, [35, 160, 106], DARK);
  doc.addImage(logo, 'PNG', M, 30, 58, 58, 'logo', 'FAST');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(24);
  doc.text('Reporte de ahorros', M + 74, 56);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(`Alcancía · ${stripEmoji(username)}`, M + 74, 76);
  doc.text(`Generado el ${now}`, M + 74, 92);

  // Tarjetas de totales
  const cards: [string, string, RGB, RGB][] = [
    ['TOTAL INGRESADO', moneyReal(all.deposits), GREEN, [223, 243, 231]],
    ['TOTAL RETIRADO', `-${moneyReal(all.withdrawals)}`, RED, [251, 231, 229]],
    ['AHORRO ACTUAL', moneyReal(all.deposits - all.withdrawals), INK, [238, 241, 236]],
    ['MOVIMIENTOS', `${all.movements}`, INK, [238, 241, 236]],
  ];
  const gap = 10;
  const cw = (W - M * 2 - gap * 3) / 4;
  cards.forEach(([label, value, color, bg], i) => {
    const x = M + i * (cw + gap);
    const y = 150;
    doc.setFillColor(...bg);
    doc.roundedRect(x, y, cw, 64, 8, 8, 'F');
    doc.setFillColor(...color);
    doc.roundedRect(x, y, 5, 64, 2, 2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(label, x + 14, y + 20);
    doc.setFontSize(15);
    doc.setTextColor(...color);
    doc.text(value, x + 14, y + 44, { maxWidth: cw - 20 });
    if (label === 'MOVIMIENTOS') {
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      doc.setFont('helvetica', 'normal');
      doc.text(`${all.depositCount} ingresos · ${all.withdrawalCount} retiros`, x + 14, y + 57);
    }
  });

  // Gráficas: cada una va COMPLETA. Si no cabe en lo que queda de la página, pasa entera a la siguiente.
  let y = 232;
  const TOP = 28;
  const BOTTOM = H - 50; // deja espacio para el pie de página
  const newPage = () => {
    doc.addPage();
    gradientBand(0, 6, [35, 160, 106], DARK);
    y = TOP;
  };
  for (const chart of [...goalsProgressCharts(goalBars), monthlyChart(months), locationDonut(slices)]) {
    let w = W - M * 2;
    let h = (chart.height / chart.width) * w;
    // Si la imagen fuera más alta que una página entera, se reduce para que quepa completa.
    if (h > BOTTOM - TOP) {
      h = BOTTOM - TOP;
      w = (chart.width / chart.height) * h;
    }
    if (y + h > BOTTOM) newPage();
    image(chart.dataUrl, chart.width, chart.height, (W - w) / 2, y, w);
    y += h + 10;
  }
  // La tabla de metas empieza en una página nueva si no queda espacio para el encabezado y unas filas.
  if (y + 90 > BOTTOM) newPage();

  autoTable(doc, {
    startY: y,
    head: [['Meta', 'A reunir', 'Reunido', 'Faltan', 'Progreso', 'Ingresado', 'Retirado', 'Mov.']],
    body: rows.map(({ goal, total, saved, missing, pct, totals }) => [
      stripEmoji(goal.name) + (goal.archived ? ' (archivada)' : ''),
      moneyReal(total),
      moneyReal(saved),
      moneyReal(missing),
      `${pct}%`,
      moneyReal(totals.deposits),
      `-${moneyReal(totals.withdrawals)}`,
      String(totals.movements),
    ]),
    foot: [
      [
        'TOTAL',
        moneyReal(rows.reduce((s, r) => s + r.total, 0)),
        moneyReal(rows.reduce((s, r) => s + r.saved, 0)),
        moneyReal(rows.reduce((s, r) => s + r.missing, 0)),
        '',
        moneyReal(all.deposits),
        `-${moneyReal(all.withdrawals)}`,
        String(all.movements),
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: GREEN, textColor: 255, fontStyle: 'bold', halign: 'center' },
    footStyles: { fillColor: INK, textColor: 255, fontStyle: 'bold' },
    showFoot: 'lastPage',
    alternateRowStyles: { fillColor: [245, 247, 244] },
    styles: { fontSize: 8.5, lineColor: [227, 231, 225], cellPadding: 5 },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right', textColor: GREEN }, 3: { halign: 'right' }, 4: { halign: 'center' }, 5: { halign: 'right' }, 6: { halign: 'right', textColor: RED }, 7: { halign: 'center' } },
    didDrawCell: (cell) => {
      // Franja con el color de cada meta
      if (cell.section === 'body' && cell.column.index === 0) {
        const g = rows[cell.row.index]?.goal;
        if (g) {
          doc.setFillColor(...hexRgb(g.color));
          doc.rect(cell.cell.x, cell.cell.y, 3, cell.cell.height, 'F');
        }
      }
    },
    margin: { left: M, right: M, top: 30, bottom: 52 },
    rowPageBreak: 'avoid',
  });

  // ===== Una página por meta =====
  for (const { goal, total, saved, missing, pct, totals } of rows) {
    doc.addPage();
    const gc = hexRgb(goal.color);
    gradientBand(0, 110, gc, mixRgb(gc, [8, 14, 30], 0.45));
    doc.addImage(emojiBadgePng(goal.emoji, goal.color, 160).dataUrl, 'PNG', M, 28, 54, 54, `emoji-${goal.id}`, 'FAST');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.text(stripEmoji(goal.name) || 'Meta', M + 68, 52, { maxWidth: W - M * 2 - 80 });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const sub = [
      goal.description && stripEmoji(goal.description),
      goal.deadline && `Fecha límite: ${formatDate(goal.deadline)}`,
      goal.archived ? 'Archivada' : pct >= 100 && total > 0 ? '¡Meta cumplida!' : '',
    ]
      .filter(Boolean)
      .join('  ·  ');
    if (sub) doc.text(sub, M + 68, 72, { maxWidth: W - M * 2 - 80 });

    // Barra de progreso
    y = 132;
    doc.setFillColor(238, 241, 236);
    doc.roundedRect(M, y, W - M * 2 - 60, 12, 6, 6, 'F');
    const fill = ((W - M * 2 - 60) * Math.min(100, pct)) / 100;
    if (fill > 0) {
      doc.setFillColor(...gc);
      doc.roundedRect(M, y, Math.max(12, fill), 12, 6, 6, 'F');
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...(pct >= 100 ? GREEN : INK));
    doc.text(`${pct}%`, W - M, y + 10, { align: 'right' });

    // Mini tarjetas
    const mini: [string, string, RGB][] = [
      ['A REUNIR', moneyReal(total), INK],
      ['REUNIDO', moneyReal(saved), GREEN],
      ['FALTAN', moneyReal(missing), missing > 0 ? RED : GREEN],
      ['MOVIMIENTOS', `${totals.movements} (${totals.depositCount} · ${totals.withdrawalCount})`, INK],
    ];
    mini.forEach(([label, value, color], i) => {
      const x = M + i * (cw + gap);
      doc.setFillColor(245, 247, 244);
      doc.roundedRect(x, y + 26, cw, 46, 6, 6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...MUTED);
      doc.text(label, x + 10, y + 42);
      doc.setFontSize(11.5);
      doc.setTextColor(...color);
      doc.text(value, x + 10, y + 61, { maxWidth: cw - 16 });
    });

    // Presupuesto
    const items = p.budgetItems.filter((i) => i.goalId === goal.id).sort((a, b) => a.order - b.order);
    autoTable(doc, {
      startY: y + 88,
      head: [['Presupuesto', 'Precio', 'Comprado']],
      body: items.length ? items.map((i) => [stripEmoji(i.name), moneyReal(i.amount), i.purchased ? 'Sí' : 'No']) : [['Sin artículos', '', '']],
      theme: 'grid',
      headStyles: { fillColor: gc, textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [245, 247, 244] },
      styles: { fontSize: 9, lineColor: [227, 231, 225], cellPadding: 5 },
      columnStyles: { 1: { halign: 'right' }, 2: { halign: 'center' } },
      didParseCell: (cell) => {
        if (cell.section === 'body' && items[cell.row.index]?.purchased) cell.cell.styles.textColor = MUTED;
      },
      margin: { left: M, right: M, top: 30, bottom: 52 },
    rowPageBreak: 'avoid',
    });

    // Movimientos con saldo acumulado
    const movs = p.movements
      .filter((m) => m.goalId === goal.id)
      .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date.localeCompare(b.date)));
    let running = 0;
    autoTable(doc, {
      startY: lastY() + 16,
      head: [['Fecha', 'Tipo', 'Concepto', 'Ubicación', 'Valor', 'Saldo']],
      body: movs.length
        ? movs.map((m) => {
            running += m.type === 'deposit' ? m.amount : -m.amount;
            return [
              formatDate(m.date),
              m.type === 'deposit' ? 'Ingreso' : 'Retiro',
              stripEmoji(m.concept),
              stripEmoji(m.location) || '—',
              `${m.type === 'deposit' ? '+' : '-'}${moneyReal(m.amount)}`,
              moneyReal(running),
            ];
          })
        : [['', '', 'Sin movimientos', '', '', '']],
      foot: movs.length
        ? [['', '', `${totals.movements} movimientos`, '', `+${moneyReal(totals.deposits)}  -${moneyReal(totals.withdrawals)}`, moneyReal(saved)]]
        : undefined,
      theme: 'grid',
      headStyles: { fillColor: gc, textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: INK, textColor: 255, fontStyle: 'bold' },
      showFoot: 'lastPage',
      alternateRowStyles: { fillColor: [245, 247, 244] },
      styles: { fontSize: 8.5, lineColor: [227, 231, 225], cellPadding: 4.5 },
      columnStyles: { 1: { halign: 'center' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
      didParseCell: (cell) => {
        if (cell.section !== 'body' || !movs.length) return;
        const isIn = movs[cell.row.index]?.type === 'deposit';
        if (cell.column.index === 1 || cell.column.index === 4) {
          cell.cell.styles.textColor = isIn ? [23, 113, 74] : RED;
          cell.cell.styles.fontStyle = 'bold';
          cell.cell.styles.fillColor = isIn ? [223, 243, 231] : [251, 231, 229];
        }
      },
      margin: { left: M, right: M, top: 30, bottom: 52 },
      rowPageBreak: 'avoid',
    });
  }

  // Retos (solo si el usuario eligió incluirlos): una página propia.
  const challengeList = challengeRows(p);
  if (challengeList.length) {
    doc.addPage();
    gradientBand(0, 70, GREEN, DARK);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(255, 255, 255);
    doc.text('Retos de ahorro', M, 44);
    autoTable(doc, {
      startY: 92,
      head: [['Reto', 'Meta', 'Progreso', 'Ahorrado', 'Inicio', 'Estado']],
      body: challengeList.map((r) => [r.title, r.goal, r.progress, moneyReal(r.saved), r.start, r.status]),
      theme: 'grid',
      headStyles: { fillColor: GREEN, textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [245, 247, 244] },
      styles: { fontSize: 8.5, lineColor: [227, 231, 225], cellPadding: 5, textColor: INK },
      columnStyles: { 2: { cellWidth: 170 }, 3: { halign: 'right', fontStyle: 'bold', textColor: [23, 113, 74] } },
      margin: { left: M, right: M, top: 30, bottom: 52 },
      rowPageBreak: 'avoid',
    });
  }

  // Pie de página con logo y numeración
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(227, 231, 225);
    doc.setLineWidth(0.6);
    doc.line(M, H - 34, W - M, H - 34);
    doc.addImage(logo, 'PNG', M, H - 28, 14, 14, 'logo', 'FAST');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(140, 150, 145);
    doc.text(`Alcancía · Reporte del ${todayISO().split('-').reverse().join('/')}`, M + 20, H - 18);
    doc.text(`Página ${i} de ${pages}`, W - M, H - 18, { align: 'right' });
  }
  return doc.output('blob');
}
