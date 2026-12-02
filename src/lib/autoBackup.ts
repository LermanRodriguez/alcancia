// Respaldo automático: al abrir la app, si ya toca (diario / semanal / mensual) y algo cambió,
// se guarda un Excel completo CIFRADO en Documentos/Alcancia/Automaticos y se conservan solo
// las últimas N copias (las más viejas se borran solas).
//
// Formato del archivo (.alcancia): JSON con el Excel cifrado con la llave de datos (AES-256-GCM)
// y esa llave envuelta con la contraseña de la cuenta (PBKDF2), igual que la base de datos.
// Para restaurarlo se necesita la contraseña que tenía la cuenta cuando se creó la copia.
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { db } from '../db/db';
import { getDataKey, openBytes, sealBytes } from '../db/encryption';
import { prepareAutoBackup } from './backup';
import { deriveKeyBytes, fromBase64 } from './crypto';
import { SAVE_FOLDER } from './files';
import { ValidationError } from './validation';

export type AutoFreq = 'daily' | 'weekly' | 'monthly';
export interface AutoBackupSettings {
  enabled: boolean;
  freq: AutoFreq;
  keep: number;
}
interface AutoBackupState {
  lastFileAt: number;
  fingerprint: string;
  lastError: string;
}

export const AUTO_FOLDER = `${SAVE_FOLDER}/Automaticos`;
export const KEEP_OPTIONS = [1, 2, 3, 5, 7, 10];
const MAGIC = 'ALCANCIA_AUTO_V1';
const NAME_RE = /^alcancia-auto-\d{4}-\d{2}-\d{2}_\d{4}\.alcancia$/;
const SETTINGS_KEY = 'autoBackup.settings';
const STATE_KEY = 'autoBackup.state';
const DEFAULTS: AutoBackupSettings = { enabled: false, freq: 'weekly', keep: 3 };

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
function writeJSON(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* almacenamiento no disponible */
  }
}

export function getAutoBackupSettings(): AutoBackupSettings {
  const s = readJSON(SETTINGS_KEY, DEFAULTS);
  return { enabled: !!s.enabled, freq: ['daily', 'weekly', 'monthly'].includes(s.freq) ? s.freq : 'weekly', keep: KEEP_OPTIONS.includes(s.keep) ? s.keep : 3 };
}
export function setAutoBackupSettings(s: AutoBackupSettings): void {
  writeJSON(SETTINGS_KEY, s);
}
export function getAutoBackupState(): AutoBackupState {
  return readJSON<AutoBackupState>(STATE_KEY, { lastFileAt: 0, fingerprint: '', lastError: '' });
}
function setState(patch: Partial<AutoBackupState>) {
  writeJSON(STATE_KEY, { ...getAutoBackupState(), ...patch });
}

export const autoBackupSupported = () => Capacitor.isNativePlatform();

/** Fecha en que toca la próxima copia según la frecuencia. */
export function nextDueAt(lastFileAt: number, freq: AutoFreq): number {
  if (!lastFileAt) return 0;
  const d = new Date(lastFileAt);
  d.setHours(0, 0, 0, 0);
  if (freq === 'daily') d.setDate(d.getDate() + 1);
  else if (freq === 'weekly') d.setDate(d.getDate() + 7);
  else {
    // Mismo día del mes siguiente; si no existe (31 de enero → febrero), el último día de ese mes.
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  return d.getTime();
}

function fileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `alcancia-auto-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}.alcancia`;
}

// ---------- Cifrado ----------
interface EncryptedFile {
  magic: typeof MAGIC;
  createdAt: number;
  iterations: number;
  kekSalt: string;
  dekWrapped: string;
  data: string;
}

/** Cifra el Excel con la llave de datos de la sesión. Requiere la app desbloqueada. */
export async function encryptBackup(userId: number, xlsx: Uint8Array): Promise<string> {
  const user = await db.users.get(userId);
  const dek = getDataKey();
  if (!user?.kekSalt || !user.dekWrapped || !dek) throw new ValidationError('La app debe estar desbloqueada para respaldar');
  try {
    const file: EncryptedFile = {
      magic: MAGIC,
      createdAt: Date.now(),
      iterations: user.iterations,
      kekSalt: user.kekSalt,
      dekWrapped: user.dekWrapped,
      data: sealBytes(dek, xlsx),
    };
    return JSON.stringify(file);
  } finally {
    dek.fill(0);
  }
}

/** ¿Es una copia automática cifrada? (se mira el contenido, no el nombre). */
export async function isEncryptedBackup(file: File): Promise<boolean> {
  const head = await file.slice(0, 40).text();
  return head.startsWith(`{"magic":"${MAGIC}"`);
}

/** Descifra una copia automática con la contraseña y devuelve el Excel que lleva adentro. */
export async function decryptBackup(file: File, password: string): Promise<File> {
  if (file.size > 60 * 1024 * 1024) throw new ValidationError('El archivo es demasiado grande');
  let parsed: EncryptedFile;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new ValidationError('El archivo de respaldo está dañado');
  }
  if (parsed.magic !== MAGIC || typeof parsed.data !== 'string' || typeof parsed.dekWrapped !== 'string' || typeof parsed.kekSalt !== 'string') {
    throw new ValidationError('El archivo no es un respaldo automático de Alcancía');
  }
  const iterations = Number.isInteger(parsed.iterations) && parsed.iterations >= 100_000 && parsed.iterations <= 5_000_000 ? parsed.iterations : 600_000;
  const kek = await deriveKeyBytes(password, fromBase64(parsed.kekSalt), iterations);
  let dek: Uint8Array;
  try {
    dek = openBytes(kek, parsed.dekWrapped);
  } catch {
    throw new ValidationError('Contraseña incorrecta. Usa la contraseña que tenía tu cuenta cuando se hizo esta copia.');
  } finally {
    kek.fill(0);
  }
  try {
    const xlsx = openBytes(dek, parsed.data);
    return new File([xlsx as Uint8Array<ArrayBuffer>], 'respaldo-automatico.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  } catch {
    throw new ValidationError('El archivo de respaldo está dañado');
  } finally {
    dek.fill(0);
  }
}

// ---------- Archivos ----------
export interface AutoBackupFile {
  name: string;
  size: number;
}

/** Copias automáticas que hay en el teléfono (solo las que creó la app, por su nombre exacto). */
export async function listAutoBackups(): Promise<AutoBackupFile[]> {
  if (!autoBackupSupported()) return [];
  try {
    const { files } = await Filesystem.readdir({ path: AUTO_FOLDER, directory: Directory.Documents });
    return files
      .filter((f) => f.type === 'file' && NAME_RE.test(f.name))
      .map((f) => ({ name: f.name, size: f.size }))
      .sort((a, b) => b.name.localeCompare(a.name)); // la más nueva primero (el nombre lleva fecha y hora)
  } catch {
    return []; // la carpeta todavía no existe
  }
}

async function removeFile(name: string) {
  if (!NAME_RE.test(name)) return; // nunca se borra algo que no haya creado el respaldo automático
  await Filesystem.deleteFile({ path: `${AUTO_FOLDER}/${name}`, directory: Directory.Documents });
}

/** Deja solo las últimas `keep` copias. */
async function rotate(keep: number): Promise<number> {
  const old = (await listAutoBackups()).slice(keep);
  let removed = 0;
  for (const f of old) {
    try {
      await removeFile(f.name);
      removed++;
    } catch {
      /* si Android no deja borrarla (por ejemplo, de una instalación anterior), se ignora */
    }
  }
  return removed;
}

export async function deleteAllAutoBackups(): Promise<number> {
  return rotate(0);
}

// ---------- Ejecución ----------
export type AutoBackupResult = 'off' | 'unsupported' | 'not-due' | 'unchanged' | 'created' | 'busy' | 'error';
let running = false;

/**
 * Se llama al abrir la app (y desde "Hacer copia ahora"). Solo crea un archivo si ya toca
 * y si algo cambió desde la última copia.
 */
export async function runAutoBackup(userId: number, opts: { force?: boolean } = {}): Promise<AutoBackupResult> {
  const settings = getAutoBackupSettings();
  if (!settings.enabled && !opts.force) return 'off';
  if (!autoBackupSupported()) return 'unsupported';
  if (running) return 'busy';
  const state = getAutoBackupState();
  if (!opts.force && Date.now() < nextDueAt(state.lastFileAt, settings.freq)) return 'not-due';
  running = true;
  try {
    const perm = await Filesystem.checkPermissions();
    if (perm.publicStorage !== 'granted' && (await Filesystem.requestPermissions()).publicStorage !== 'granted') {
      setState({ lastError: 'Sin permiso de almacenamiento' });
      return 'error';
    }
    const prep = await prepareAutoBackup();
    if (prep.fingerprint === state.fingerprint && (await listAutoBackups()).length > 0) return 'unchanged';
    const xlsx = new Uint8Array(await (await prep.build()).arrayBuffer());
    const content = await encryptBackup(userId, xlsx);
    await Filesystem.writeFile({ path: `${AUTO_FOLDER}/${fileName()}`, data: content, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true });
    await rotate(settings.keep);
    setState({ lastFileAt: Date.now(), fingerprint: prep.fingerprint, lastError: '' });
    return 'created';
  } catch (err) {
    console.warn('Respaldo automático falló', err);
    setState({ lastError: err instanceof ValidationError ? err.message : 'No se pudo guardar la copia' });
    return 'error';
  } finally {
    running = false;
  }
}
