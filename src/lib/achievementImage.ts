// Genera una imagen vertical (1080x1920, formato "estado/historia") para presumir una meta cumplida.
import { moneyReal } from './format';

const W = 1080;
const H = 1920;

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(hex: string, target: [number, number, number], t: number): string {
  const [r, g, b] = hexToRgb(hex);
  const m = (a: number, b2: number) => Math.round(a + (b2 - a) * t);
  return `rgb(${m(r, target[0])}, ${m(g, target[1])}, ${m(b, target[2])})`;
}

/** Generador pseudoaleatorio con semilla: la misma meta produce siempre la misma imagen. */
function seeded(seed: number) {
  let s = seed || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Escribe texto ajustando el tamaño para que quepa en el ancho dado. */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, size: number, weight = 800) {
  let s = size;
  do {
    ctx.font = `${weight} ${s}px "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    s -= 4;
  } while (ctx.measureText(text).width > maxWidth && s > 28);
  ctx.fillText(text, x, y);
}

export interface AchievementImageData {
  goalName: string;
  emoji: string;
  color: string;
  amount: number;
  days: number;
  completedAt: number;
  username: string;
}

export async function renderAchievementImage(d: AchievementImageData): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const rand = seeded(Math.floor(d.completedAt / 1000) + d.goalName.length * 97);

  // Fondo: degradado del color de la meta hacia tonos profundos.
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, mix(d.color, [255, 255, 255], 0.12));
  bg.addColorStop(0.5, d.color);
  bg.addColorStop(1, mix(d.color, [8, 14, 30], 0.7));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Brillos suaves.
  for (const [x, y, r, a] of [
    [180, 260, 520, 0.35],
    [W - 120, H - 380, 620, 0.25],
    [W / 2, 780, 700, 0.18],
  ] as const) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // Rayos de sol detrás del trofeo.
  const cx = W / 2;
  const cy = 760;
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 24; i++) {
    ctx.rotate((Math.PI * 2) / 24);
    const ray = ctx.createLinearGradient(0, 0, 0, -900);
    ray.addColorStop(0, 'rgba(255,255,255,0.22)');
    ray.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = ray;
    ctx.beginPath();
    ctx.moveTo(-18, 0);
    ctx.lineTo(18, 0);
    ctx.lineTo(70, -900);
    ctx.lineTo(-70, -900);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Confeti.
  const palette = ['#ffd84d', '#ffffff', '#ff7a59', '#7cf2b8', '#8fb6ff', '#f9a8ff'];
  for (let i = 0; i < 140; i++) {
    const x = rand() * W;
    const y = rand() * H;
    if (Math.hypot(x - cx, y - cy) < 330) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI);
    ctx.globalAlpha = 0.55 + rand() * 0.45;
    ctx.fillStyle = palette[i % palette.length];
    const s = 10 + rand() * 18;
    if (rand() > 0.55) {
      ctx.beginPath();
      ctx.arc(0, 0, s / 2.4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      roundRect(ctx, -s / 2, -s / 5, s, s / 2.4, 3);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // Medalla con el emoji.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 20;
  const ring = ctx.createLinearGradient(cx - 260, cy - 260, cx + 260, cy + 260);
  ring.addColorStop(0, '#fff3b0');
  ring.addColorStop(0.5, '#ffcf3f');
  ring.addColorStop(1, '#f59e0b');
  ctx.fillStyle = ring;
  ctx.beginPath();
  ctx.arc(cx, cy, 255, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, 222, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '230px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.fillText(d.emoji, cx, cy + 14);

  // Cinta "META CUMPLIDA".
  const ribbonY = cy + 250;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.3)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, cx - 330, ribbonY - 58, 660, 116, 58);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = mix(d.color, [8, 14, 30], 0.35);
  ctx.font = '900 64px "Inter", system-ui, sans-serif';
  ctx.fillText('¡META CUMPLIDA!', cx, ribbonY + 4);

  // Textos.
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = 18;
  ctx.font = '700 46px "Inter", system-ui, sans-serif';
  ctx.globalAlpha = 0.9;
  ctx.fillText('🏆  Lo logré', cx, 230);
  ctx.globalAlpha = 1;

  fitText(ctx, d.goalName, cx, 1210, W - 160, 104, 900);

  ctx.font = '600 44px "Inter", system-ui, sans-serif';
  ctx.globalAlpha = 0.9;
  ctx.fillText('Ahorré', cx, 1345);
  ctx.globalAlpha = 1;
  fitText(ctx, moneyReal(d.amount), cx, 1450, W - 200, 132, 900);

  // Tarjetas de datos.
  const date = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }).format(d.completedAt);
  const stats: [string, string][] = [
    [`${d.days}`, d.days === 1 ? 'día' : 'días'],
    ['100%', 'completado'],
  ];
  ctx.shadowBlur = 0;
  stats.forEach(([big, small], i) => {
    const x = cx - 250 + i * 500;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    roundRect(ctx, x - 200, 1560, 400, 170, 36);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 72px "Inter", system-ui, sans-serif';
    ctx.fillText(big, x, 1630);
    ctx.font = '600 34px "Inter", system-ui, sans-serif';
    ctx.globalAlpha = 0.85;
    ctx.fillText(small, x, 1690);
    ctx.globalAlpha = 1;
  });

  ctx.font = '500 34px "Inter", system-ui, sans-serif';
  ctx.globalAlpha = 0.85;
  ctx.fillText(date, cx, 1795);
  ctx.globalAlpha = 0.75;
  ctx.font = '700 32px "Inter", system-ui, sans-serif';
  ctx.fillText('Alcancía · ahorrando con propósito', cx, 1860);
  ctx.globalAlpha = 1;

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo generar la imagen'))), 'image/png'));
}
