// Desbloqueo con huella o con reconocimiento facial (solo uno de los dos a la vez).
//
// - Huella: la llave de datos se guarda en el Android Keystore / iOS Keychain atada a la biometría
//   FUERTE (clase 3). El hardware solo la entrega tras una huella válida. Si se registra una huella
//   nueva, la credencial se invalida y hay que volver a activarla.
// - Rostro: en la mayoría de teléfonos Android el reconocimiento facial es biometría "débil" (clase 2)
//   y Android NO permite usarla para abrir llaves del Keystore. Por eso la llave se guarda cifrada en
//   el almacén seguro del teléfono (sin atarla a la biometría) y la app solo la lee después de que el
//   sistema confirme el rostro. Es menos fuerte que la huella; Configuración lo explica.
import { Capacitor } from '@capacitor/core';
import { AccessControl, BiometryType, NativeBiometric } from '@capgo/capacitor-native-biometric';
import { getMeta, setMeta } from '../db/db';
import { fromBase64, toBase64 } from '../lib/crypto';
import { markIdentityConfirmed } from './identity';

const SERVER = 'com.alcancia.ahorros.vault'; // huella (se mantiene el nombre de versiones anteriores)
const FACE_SERVER = 'com.alcancia.ahorros.vault.face';
const ENABLED_KEY = 'security.biometric';
const METHOD_KEY = 'security.biometricMethod';

export type BiometricMethod = 'fingerprint' | 'face';

export const METHOD_LABEL: Record<BiometricMethod, string> = { fingerprint: 'huella', face: 'rostro' };

export interface BiometricInfo {
  /** Hay al menos un método disponible en el teléfono. */
  available: boolean;
  canFingerprint: boolean;
  canFace: boolean;
  /** Texto del método activo (o del disponible): "huella", "rostro" o "biometría". */
  label: string;
}

const NONE: BiometricInfo = { available: false, canFingerprint: false, canFace: false, label: 'biometría' };

async function deviceBiometrics(): Promise<Omit<BiometricInfo, 'label'>> {
  if (!Capacitor.isNativePlatform()) return NONE;
  try {
    const r = await NativeBiometric.isAvailable({ useFallback: false });
    if (!r.isAvailable) return NONE;
    const t = r.biometryType;
    const canFingerprint = t === BiometryType.FINGERPRINT || t === BiometryType.TOUCH_ID || t === BiometryType.MULTIPLE;
    const canFace = t === BiometryType.FACE_AUTHENTICATION || t === BiometryType.FACE_ID || t === BiometryType.MULTIPLE;
    return { available: canFingerprint || canFace, canFingerprint, canFace };
  } catch {
    return NONE;
  }
}

export async function getBiometricMethod(): Promise<BiometricMethod> {
  return (await getMeta<BiometricMethod>(METHOD_KEY, 'fingerprint')) === 'face' ? 'face' : 'fingerprint';
}

export async function biometricInfo(): Promise<BiometricInfo> {
  const d = await deviceBiometrics();
  const enabled = await getMeta<boolean>(ENABLED_KEY, false);
  const method = await getBiometricMethod();
  const label = enabled ? METHOD_LABEL[method] : d.canFingerprint && !d.canFace ? 'huella' : d.canFace && !d.canFingerprint ? 'rostro' : 'biometría';
  return { ...d, label };
}

/** Activo y el método elegido sigue existiendo en el teléfono. */
export async function isBiometricEnabled(): Promise<boolean> {
  if (!(await getMeta<boolean>(ENABLED_KEY, false))) return false;
  const d = await deviceBiometrics();
  return (await getBiometricMethod()) === 'face' ? d.canFace : d.canFingerprint;
}

async function deleteAll() {
  for (const server of [SERVER, FACE_SERVER]) {
    try {
      await NativeBiometric.deleteCredentials({ server });
    } catch {
      /* no había credenciales */
    }
  }
}

/** iOS (Face ID / Touch ID) siempre es biometría fuerte. */
const isIOS = () => Capacitor.getPlatform() === 'ios';

/**
 * Activa el desbloqueo con el método elegido. Si había otro activo, se reemplaza:
 * solo puede haber uno (huella O rostro).
 */
export async function enableBiometric(username: string, dataKey: Uint8Array, method: BiometricMethod): Promise<void> {
  await deleteAll();
  if (method === 'face' && !isIOS()) {
    // Confirmar primero que el rostro funciona, y luego guardar la llave en el almacén seguro.
    await NativeBiometric.verifyIdentity({
      title: 'Activar desbloqueo con rostro',
      subtitle: 'Mira la pantalla para confirmar',
      negativeButtonText: 'Cancelar',
      allowedBiometryTypes: [BiometryType.FACE_AUTHENTICATION],
      maxAttempts: 3,
    });
    await NativeBiometric.setCredentials({ username, password: toBase64(dataKey), server: FACE_SERVER, accessControl: AccessControl.NONE });
  } else {
    await NativeBiometric.setCredentials({
      username,
      password: toBase64(dataKey),
      server: SERVER,
      accessControl: AccessControl.BIOMETRY_CURRENT_SET,
      title: method === 'face' ? 'Activar desbloqueo con rostro' : 'Activar desbloqueo con huella',
      negativeButtonText: 'Cancelar',
    });
  }
  await setMeta(METHOD_KEY, method);
  await setMeta(ENABLED_KEY, true);
}

export async function disableBiometric(): Promise<void> {
  await deleteAll();
  await setMeta(ENABLED_KEY, false);
}

/** Muestra el prompt del método activo y devuelve la llave de datos guardada. */
export async function unlockWithBiometric(): Promise<{ username: string; dataKey: Uint8Array }> {
  const method = await getBiometricMethod();
  try {
    if (method === 'face' && !isIOS()) {
      await NativeBiometric.verifyIdentity({
        title: 'Desbloquear Alcancía',
        subtitle: 'Mira la pantalla',
        negativeButtonText: 'Usar contraseña',
        allowedBiometryTypes: [BiometryType.FACE_AUTHENTICATION],
        maxAttempts: 3,
      });
      const c = await NativeBiometric.getCredentials({ server: FACE_SERVER });
      return { username: c.username, dataKey: fromBase64(c.password) };
    }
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

/** Confirma identidad con el método activo para acciones sensibles. */
export async function verifyWithBiometric(reason: string): Promise<void> {
  const method = await getBiometricMethod();
  await NativeBiometric.verifyIdentity({
    reason,
    title: 'Confirma tu identidad',
    subtitle: reason,
    negativeButtonText: 'Cancelar',
    allowedBiometryTypes: isIOS() ? undefined : [method === 'face' ? BiometryType.FACE_AUTHENTICATION : BiometryType.FINGERPRINT],
    maxAttempts: 3,
  });
  markIdentityConfirmed();
}
