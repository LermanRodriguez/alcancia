// Sonidos de logro sintetizados con Web Audio (sin archivos, funcionan sin internet).
import { getMeta, setMeta } from '../db/db';

export type SoundId = 'campanitas' | 'fanfarria' | 'moneda' | 'arcade' | 'arpa' | 'burbujas' | 'triunfo' | 'silencio';

export const SOUNDS: { id: SoundId; name: string; emoji: string }[] = [
  { id: 'campanitas', name: 'Campanitas', emoji: '🔔' },
  { id: 'fanfarria', name: 'Fanfarria', emoji: '🎺' },
  { id: 'moneda', name: 'Moneda', emoji: '🪙' },
  { id: 'arcade', name: 'Arcade', emoji: '🕹️' },
  { id: 'arpa', name: 'Arpa mágica', emoji: '🪄' },
  { id: 'burbujas', name: 'Burbujas', emoji: '🫧' },
  { id: 'triunfo', name: 'Triunfo', emoji: '🏆' },
  { id: 'silencio', name: 'Sin sonido', emoji: '🔇' },
];

const KEY = 'sound.achievement';
export const DEFAULT_SOUND: SoundId = 'campanitas';

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Los navegadores exigen un toque del usuario antes de reproducir audio: se "desbloquea" con el primero. */
export function unlockAudioOnFirstTouch(): void {
  const unlock = () => {
    audio();
    window.removeEventListener('pointerdown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
}

interface Note {
  f: number; // frecuencia Hz
  t: number; // inicio (s)
  d: number; // duración (s)
  type?: OscillatorType;
  g?: number; // volumen
  to?: number; // frecuencia final (glissando)
}

function play(notes: Note[]) {
  const ac = audio();
  if (!ac) return;
  const master = ac.createGain();
  master.gain.value = 0.35;
  master.connect(ac.destination);
  const now = ac.currentTime + 0.02;
  for (const n of notes) {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = n.type ?? 'sine';
    osc.frequency.setValueAtTime(n.f, now + n.t);
    if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, now + n.t + n.d);
    const peak = n.g ?? 0.6;
    gain.gain.setValueAtTime(0.0001, now + n.t);
    gain.gain.exponentialRampToValueAtTime(peak, now + n.t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
    osc.connect(gain).connect(master);
    osc.start(now + n.t);
    osc.stop(now + n.t + n.d + 0.05);
  }
}

const N = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98, C7: 2093, B5: 987.77, G4: 392 };

const PATTERNS: Record<Exclude<SoundId, 'silencio'>, Note[]> = {
  campanitas: [
    { f: N.C6, t: 0, d: 0.9 },
    { f: N.C6 * 2.01, t: 0, d: 0.5, g: 0.12 },
    { f: N.E6, t: 0.12, d: 0.9 },
    { f: N.E6 * 2.01, t: 0.12, d: 0.5, g: 0.12 },
    { f: N.G6, t: 0.24, d: 1 },
    { f: N.C7, t: 0.36, d: 1.3, g: 0.5 },
  ],
  fanfarria: [
    { f: N.G4, t: 0, d: 0.16, type: 'triangle' },
    { f: N.C5, t: 0.16, d: 0.16, type: 'triangle' },
    { f: N.E5, t: 0.32, d: 0.16, type: 'triangle' },
    { f: N.G5, t: 0.48, d: 0.7, type: 'triangle' },
    { f: N.C5, t: 0.48, d: 0.7, type: 'triangle', g: 0.35 },
    { f: N.E5, t: 0.48, d: 0.7, type: 'triangle', g: 0.35 },
  ],
  moneda: [
    { f: N.B5, t: 0, d: 0.09, type: 'square', g: 0.3 },
    { f: N.E6, t: 0.08, d: 0.55, type: 'square', g: 0.3 },
  ],
  arcade: [N.C5, N.E5, N.G5, N.C6, N.E6, N.G6, N.C7].map((f, i) => ({ f, t: i * 0.06, d: 0.12, type: 'square' as const, g: 0.22 })),
  arpa: [N.C5, N.D5, N.E5, N.G5, N.A5, N.C6, N.D6, N.E6, N.G6].map((f, i) => ({ f, t: i * 0.07, d: 0.8, g: 0.4 })),
  burbujas: [
    { f: 300, to: 900, t: 0, d: 0.15, g: 0.5 },
    { f: 400, to: 1200, t: 0.14, d: 0.15, g: 0.5 },
    { f: 500, to: 1500, t: 0.28, d: 0.18, g: 0.5 },
    { f: N.C6, t: 0.46, d: 0.5, g: 0.35 },
  ],
  triunfo: [
    { f: N.C5, t: 0, d: 0.12, type: 'sawtooth', g: 0.18 },
    { f: N.C5, t: 0.13, d: 0.12, type: 'sawtooth', g: 0.18 },
    { f: N.C5, t: 0.26, d: 0.12, type: 'sawtooth', g: 0.18 },
    { f: N.G5, t: 0.4, d: 0.9, type: 'sawtooth', g: 0.2 },
    { f: N.E5, t: 0.4, d: 0.9, type: 'triangle', g: 0.3 },
    { f: N.C6, t: 0.4, d: 1.1, type: 'triangle', g: 0.3 },
  ],
};

export function playSound(id: SoundId): void {
  if (id === 'silencio') return;
  try {
    play(PATTERNS[id]);
  } catch {
    /* audio no disponible */
  }
}

export async function getAchievementSound(): Promise<SoundId> {
  const v = await getMeta<string>(KEY, DEFAULT_SOUND);
  return SOUNDS.some((s) => s.id === v) ? (v as SoundId) : DEFAULT_SOUND;
}

export async function setAchievementSound(id: SoundId): Promise<void> {
  if (!SOUNDS.some((s) => s.id === id)) return;
  await setMeta(KEY, id);
}

export async function playAchievementSound(): Promise<void> {
  playSound(await getAchievementSound());
}

// ---------- Sonidos de acciones (ingresar, retirar, eliminar…) ----------
export type ActionSound = 'deposit' | 'withdrawal' | 'create' | 'delete' | 'undo' | 'check' | 'uncheck' | 'complete' | 'success' | 'error';

const ACTIONS_KEY = 'sound.actions';
let actionsEnabled = true; // en memoria para que el sonido salga sin demora

const ACTION_PATTERNS: Record<ActionSound, Note[]> = {
  // Moneda que cae en la alcancía: dos tonos que suben
  deposit: [
    { f: 1318.51, t: 0, d: 0.08, type: 'square', g: 0.16 },
    { f: 1975.53, t: 0.07, d: 0.32, type: 'square', g: 0.16 },
    { f: 2637, t: 0.07, d: 0.25, g: 0.1 },
  ],
  // Retiro: dos notas que bajan, suave
  withdrawal: [
    { f: 880, t: 0, d: 0.12, type: 'triangle', g: 0.45 },
    { f: 587.33, t: 0.1, d: 0.25, type: 'triangle', g: 0.45 },
  ],
  // Meta creada: acorde brillante
  create: [
    { f: 659.25, t: 0, d: 0.35, g: 0.4 },
    { f: 830.61, t: 0.06, d: 0.35, g: 0.35 },
    { f: 987.77, t: 0.12, d: 0.5, g: 0.35 },
  ],
  // Eliminar: barrido hacia abajo
  delete: [{ f: 620, to: 180, t: 0, d: 0.22, type: 'triangle', g: 0.45 }],
  // Deshacer: barrido hacia arriba
  undo: [{ f: 220, to: 760, t: 0, d: 0.2, type: 'triangle', g: 0.45 }],
  // Marcar comprado: "tic" corto
  check: [
    { f: 1567.98, t: 0, d: 0.06, g: 0.4 },
    { f: 2093, t: 0.05, d: 0.12, g: 0.35 },
  ],
  uncheck: [{ f: 1046.5, t: 0, d: 0.08, g: 0.3 }],
  // Meta cumplida: arpegio de celebración
  complete: [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].map((f, i) => ({ f, t: i * 0.08, d: 0.9 - i * 0.05, type: 'triangle' as const, g: 0.4 })),
  // Exportar/restaurar/guardar ajustes
  success: [
    { f: 783.99, t: 0, d: 0.15, g: 0.4 },
    { f: 1174.66, t: 0.1, d: 0.35, g: 0.4 },
  ],
  // Error de validación: zumbido grave y corto
  error: [
    { f: 196, t: 0, d: 0.12, type: 'square', g: 0.12 },
    { f: 174.61, t: 0.12, d: 0.18, type: 'square', g: 0.12 },
  ],
};

export function playAction(action: ActionSound): void {
  if (!actionsEnabled) return;
  try {
    play(ACTION_PATTERNS[action]);
  } catch {
    /* audio no disponible */
  }
}

/** Carga la preferencia al iniciar la app. */
export async function loadSoundPreferences(): Promise<void> {
  actionsEnabled = await getMeta<boolean>(ACTIONS_KEY, true);
}

export function actionSoundsEnabled(): boolean {
  return actionsEnabled;
}

export async function setActionSoundsEnabled(enabled: boolean): Promise<void> {
  actionsEnabled = enabled;
  await setMeta(ACTIONS_KEY, enabled);
}
