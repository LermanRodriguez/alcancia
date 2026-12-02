// Desbloqueo con huella / rostro.
// La llave de datos se guarda en el almacén seguro del teléfono (Android Keystore / iOS Keychain)
// protegida por hardware: solo se puede leer tras una autenticación biométrica exitosa.
// Si se registra una huella nueva, la credencial se invalida y hay que volver a activarla.
import { Capacitor } from '@capacitor/core';
import { AccessControl, BiometryType, NativeBiometric } from '@capgo/capacitor-native-biometric';
import { getMeta, setMeta } from '../db/db';
import { fromBase64, toBase64 } from '../lib/crypto';
import { markIdentityConfirmed } from './identity';

const SERVER = 'com.alcancia.ahorros.vault';
const ENABLED_KEY = 'security.biometric';

export interface BiometricInfo {
  available: boolean;
  label: string; // "huella", "rostro" o "biometría"
}

export async function biometricInfo(): Promise<BiometricInfo> {
  if (!Capacitor.isNativePlatform()) return { available: false, label: 'biometría' };
  try {
    const r = await NativeBiometric.isAvailable({ useFallback: false });
    const face = r.biometryType === BiometryType.FACE_ID || r.biometryType === BiometryType.FACE_AUTHENTICATION;
    const finger = r.biometryType === BiometryType.TOUCH_ID || r.biometryType === BiometryType.FINGERPRINT;
    return { available: r.isAvailable, label: face ? 'rostro' : finger ? 'huella' : 'biometría' };
  } catch {
    return { available: false, label: 'biometría' };
  }
}

export async function isBiometricEnabled(): Promise<boolean> {
  if (!(await getMeta<boolean>(ENABLED_KEY, false))) return false;
  return (await biometricInfo()).available;
}

/** Activa el desbloqueo biométrico (el usuario debe estar autenticado y aceptar el prompt). */
export async function enableBiometric(username: string, dataKey: Uint8Array): Promise<void> {
  await NativeBiometric.setCredentials({
    username,
    password: toBase64(dataKey),
    server: SERVER,
    accessControl: AccessControl.BIOMETRY_CURRENT_SET,
    title: 'Activar desbloqueo biométrico',
    negativeButtonText: 'Cancelar',
  });
  await setMeta(ENABLED_KEY, true);
}

export async function disableBiometric(): Promise<void> {
  try {
    await NativeBiometric.deleteCredentials({ server: SERVER });
  } catch {
    /* no había credenciales */
  }
  await setMeta(ENABLED_KEY, false);
}

/** Muestra el prompt y devuelve la llave de datos guardada. */
export async function unlockWithBiometric(): Promise<{ username: string; dataKey: Uint8Array }> {
  try {
    const c = await NativeBiometric.getSecureCredentials({
      server: SERVER,
      title: 'Desbloquear Alcancía',
      negativeButtonText: 'Usar contraseña',
    });
    return { username: c.username, dataKey: fromBase64(c.password) };
  } catch (err) {
    const code = Number((err as { code?: unknown })?.code);
    if (code === 21) await setMeta(ENABLED_KEY, false); // credencial invalidada (cambió la biometría)
    throw err;
  }
}

/** Confirma identidad con biometría para acciones sensibles. */
export async function verifyWithBiometric(reason: string): Promise<void> {
  await NativeBiometric.verifyIdentity({ reason, title: 'Confirma tu identidad', subtitle: reason, negativeButtonText: 'Cancelar' });
  markIdentityConfirmed();
}
