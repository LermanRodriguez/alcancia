import { db, getMeta, setMeta } from '../db/db';
import { newDataKey, openBytes, sealBytes, setDataKey } from '../db/encryption';
import type { User } from '../db/types';
import { clearIdentity, markIdentityConfirmed } from './identity';
import { deriveKeyBytes, fromBase64, hashPassword, PBKDF2_ITERATIONS, randomBytes, timingSafeEqual, toBase64 } from '../lib/crypto';
import { changePasswordSchema, loginSchema, parseOrThrow, registerSchema, ValidationError } from '../lib/validation';

export interface SessionUser {
  id: number;
  username: string;
}

interface Lockout {
  failures: number;
  lockedUntil: number;
}

const LOCKOUT_KEY = 'auth.lockout';
const FREE_ATTEMPTS = 5;
const BASE_LOCK_MS = 30_000;
const MAX_LOCK_MS = 15 * 60_000;
const GENERIC_ERROR = 'Usuario o contraseña incorrectos';

export async function hasAccount(): Promise<boolean> {
  return (await db.users.count()) > 0;
}

/** Cifra la llave de datos con una llave derivada de la contraseña. */
async function wrapDataKey(password: string, dek: Uint8Array) {
  const kekSalt = randomBytes(16);
  const kek = await deriveKeyBytes(password, kekSalt);
  const dekWrapped = sealBytes(kek, dek);
  kek.fill(0);
  return { kekSalt: toBase64(kekSalt), dekWrapped };
}

async function unwrapDataKey(user: User, password: string): Promise<Uint8Array> {
  const kek = await deriveKeyBytes(password, fromBase64(user.kekSalt!), user.iterations);
  try {
    return openBytes(kek, user.dekWrapped!);
  } finally {
    kek.fill(0);
  }
}

/** Cifra los registros que existían antes de activar el cifrado. */
async function encryptLegacyData(): Promise<void> {
  await db.transaction('rw', db.goals, db.budgetItems, db.movements, async () => {
    // Al leer se descifra (o se devuelve tal cual si estaba en claro) y al escribir se cifra.
    await db.goals.bulkPut(await db.goals.toArray());
    await db.budgetItems.bulkPut(await db.budgetItems.toArray());
    await db.movements.bulkPut(await db.movements.toArray());
  });
}

export async function register(input: { username: string; password: string; confirm: string }): Promise<SessionUser> {
  const data = parseOrThrow(registerSchema, input);
  if (await hasAccount()) throw new ValidationError('Ya existe una cuenta en este dispositivo');
  const salt = randomBytes(16);
  const dek = newDataKey();
  const [hash, wrapped] = await Promise.all([hashPassword(data.password, salt), wrapDataKey(data.password, dek)]);
  const id = (await db.users.add({
    username: data.username,
    hash,
    salt: toBase64(salt),
    iterations: PBKDF2_ITERATIONS,
    createdAt: Date.now(),
    ...wrapped,
  })) as number;
  setDataKey(dek);
  dek.fill(0);
  return { id, username: data.username };
}

export async function lockRemainingMs(): Promise<number> {
  const lock = await getMeta<Lockout>(LOCKOUT_KEY, { failures: 0, lockedUntil: 0 });
  return Math.max(0, lock.lockedUntil - Date.now());
}

async function registerFailure(): Promise<void> {
  const lock = await getMeta<Lockout>(LOCKOUT_KEY, { failures: 0, lockedUntil: 0 });
  const failures = lock.failures + 1;
  let lockedUntil = 0;
  if (failures >= FREE_ATTEMPTS) {
    const ms = Math.min(MAX_LOCK_MS, BASE_LOCK_MS * 2 ** (failures - FREE_ATTEMPTS));
    lockedUntil = Date.now() + ms;
  }
  await setMeta<Lockout>(LOCKOUT_KEY, { failures, lockedUntil });
}

async function verify(user: User | undefined, password: string): Promise<boolean> {
  // Si el usuario no existe igual se calcula un hash para no revelar su existencia por tiempo de respuesta.
  const salt = user ? fromBase64(user.salt) : randomBytes(16);
  const hash = await hashPassword(password, salt, user?.iterations ?? PBKDF2_ITERATIONS);
  return user ? timingSafeEqual(hash, user.hash) : false;
}

export async function login(input: { username: string; password: string }): Promise<SessionUser> {
  const data = parseOrThrow(loginSchema, input);
  const remaining = await lockRemainingMs();
  if (remaining > 0) throw new ValidationError(`Demasiados intentos. Espera ${Math.ceil(remaining / 1000)} s`);

  const user = await db.users.where('username').equals(data.username).first();
  const hasEnvelope = !!(user?.dekWrapped && user.kekSalt);
  // Verificación y derivación de la llave en paralelo para no duplicar el tiempo de espera.
  const [ok, dek] = await Promise.all([
    verify(user, data.password),
    hasEnvelope ? unwrapDataKey(user!, data.password).catch(() => null) : Promise.resolve(null),
  ]);
  if (!ok || !user) {
    dek?.fill(0);
    await registerFailure();
    throw new ValidationError(GENERIC_ERROR);
  }
  await setMeta<Lockout>(LOCKOUT_KEY, { failures: 0, lockedUntil: 0 });

  if (dek) {
    setDataKey(dek);
    dek.fill(0);
  } else {
    // Cuenta creada antes del cifrado: se genera la llave y se cifran los datos existentes.
    const fresh = newDataKey();
    await db.users.update(user.id!, await wrapDataKey(data.password, fresh));
    setDataKey(fresh);
    fresh.fill(0);
    await encryptLegacyData();
  }
  return { id: user.id!, username: user.username };
}

/** Inicia sesión con una llave de datos ya recuperada (desbloqueo biométrico). */
export async function loginWithDataKey(username: string, dek: Uint8Array): Promise<SessionUser> {
  const user = await db.users.where('username').equals(username).first();
  if (!user) throw new ValidationError('No se encontró la cuenta');
  setDataKey(dek);
  try {
    await db.goals.limit(1).toArray(); // si la llave no corresponde, el descifrado falla aquí
  } catch {
    setDataKey(null);
    throw new ValidationError('No se pudo desbloquear con biometría. Usa tu contraseña.');
  }
  return { id: user.id!, username: user.username };
}

export function lockData(): void {
  setDataKey(null);
  clearIdentity();
}

/** Confirma la identidad con la contraseña (para acciones sensibles). */
export async function confirmPassword(userId: number, password: string): Promise<void> {
  const remaining = await lockRemainingMs();
  if (remaining > 0) throw new ValidationError(`Demasiados intentos. Espera ${Math.ceil(remaining / 1000)} s`);
  const user = await db.users.get(userId);
  if (!password || !(await verify(user, password))) {
    await registerFailure();
    throw new ValidationError('La contraseña no es correcta');
  }
  await setMeta<Lockout>(LOCKOUT_KEY, { failures: 0, lockedUntil: 0 });
  markIdentityConfirmed();
}

export async function changePassword(userId: number, input: { current: string; password: string; confirm: string }): Promise<void> {
  const data = parseOrThrow(changePasswordSchema, input);
  const user = await db.users.get(userId);
  if (!(await verify(user, data.current)) || !user) throw new ValidationError('La contraseña actual no es correcta');
  const dek = await unwrapDataKey(user, data.current);
  const salt = randomBytes(16);
  const [hash, wrapped] = await Promise.all([hashPassword(data.password, salt), wrapDataKey(data.password, dek)]);
  dek.fill(0);
  await db.users.update(userId, { hash, salt: toBase64(salt), iterations: PBKDF2_ITERATIONS, ...wrapped });
}

/** Borra TODOS los datos de la app (requiere la contraseña). */
export async function wipeAll(userId: number, password: string): Promise<void> {
  const user = await db.users.get(userId);
  if (!password || !(await verify(user, password))) throw new ValidationError('La contraseña no es correcta');
  setDataKey(null);
  await db.delete();
  await db.open();
}
