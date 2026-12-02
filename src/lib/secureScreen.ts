// Bloqueo de capturas de pantalla (plugin nativo propio: android/.../SecureScreenPlugin.java).
import { Capacitor, registerPlugin } from '@capacitor/core';
import { getMeta, setMeta } from '../db/db';

interface SecureScreenPlugin {
  enable(): Promise<void>;
  disable(): Promise<void>;
}

const SecureScreen = registerPlugin<SecureScreenPlugin>('SecureScreen');
const KEY = 'security.blockScreenshots';

export const screenshotBlockSupported = () => Capacitor.getPlatform() === 'android';

async function apply(enabled: boolean): Promise<void> {
  if (!screenshotBlockSupported()) return;
  try {
    if (enabled) await SecureScreen.enable();
    else await SecureScreen.disable();
  } catch (err) {
    console.warn('No se pudo cambiar el bloqueo de capturas', err);
  }
}

export async function isScreenshotBlockOn(): Promise<boolean> {
  return getMeta<boolean>(KEY, false);
}

export async function setScreenshotBlock(enabled: boolean): Promise<void> {
  await setMeta(KEY, enabled);
  await apply(enabled);
}

/** Aplica la preferencia guardada al abrir la app. */
export async function applySavedScreenshotBlock(): Promise<void> {
  await apply(await isScreenshotBlockOn());
}
