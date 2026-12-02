import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Nombre de archivo seguro (sin rutas ni caracteres especiales). */
export function safeFileName(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^[._]+/, '')
      .slice(0, 80) || 'archivo'
  );
}

/**
 * Entrega un archivo al usuario.
 * - En el teléfono: lo guarda en la caché privada y abre el menú "Compartir"
 *   (desde ahí se puede guardar en Archivos, Drive, enviarlo por WhatsApp, etc.).
 * - En el navegador: lo descarga.
 */
export async function deliverFile(fileName: string, blob: Blob, options: { title: string; text?: string }): Promise<void> {
  const name = safeFileName(fileName);
  if (Capacitor.isNativePlatform()) {
    const data = await blobToBase64(blob);
    const { uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    await Share.share({ title: options.title, text: options.text, files: [uri], dialogTitle: options.title });
    return;
  }
  // Web: intenta el menú nativo de compartir con archivos; si no, descarga.
  const file = new File([blob], name, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (options.text && nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: options.title, text: options.text });
      return;
    } catch {
      /* el usuario canceló o no está soportado: se descarga */
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ---------- Guardar en el almacenamiento del teléfono ----------
export const SAVE_FOLDER = 'Alcancia';

export interface SaveResult {
  saved: boolean;
  location: string; // ruta legible para mostrar al usuario
  error?: string;
}

/** Nombre con fecha y hora para no sobrescribir respaldos anteriores: base-2026-12-02_1537.ext */
export function stampedName(base: string, ext: string): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${base}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.${ext}`;
}

/**
 * Guarda el archivo en el teléfono, en la carpeta pública Documentos/Alcancia
 * (visible en la app "Archivos" / "Mis archivos"). En el navegador lo descarga.
 */
export async function saveToDevice(fileName: string, blob: Blob): Promise<SaveResult> {
  const name = safeFileName(fileName);
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return { saved: true, location: `Descargas/${name}` };
  }
  try {
    // Android 10 o anterior necesita permiso de almacenamiento; en Android 11+ se concede solo.
    const perm = await Filesystem.checkPermissions();
    if (perm.publicStorage !== 'granted') {
      const req = await Filesystem.requestPermissions();
      if (req.publicStorage !== 'granted') {
        return { saved: false, location: '', error: 'Sin permiso de almacenamiento. Actívalo en los ajustes del teléfono.' };
      }
    }
    const data = await blobToBase64(blob);
    await Filesystem.writeFile({ path: `${SAVE_FOLDER}/${name}`, data, directory: Directory.Documents, recursive: true });
    return { saved: true, location: `Documentos/${SAVE_FOLDER}/${name}` };
  } catch (err) {
    console.warn('No se pudo guardar en el teléfono', err);
    return { saved: false, location: '', error: 'No se pudo guardar en el teléfono. Puedes compartirlo y guardarlo desde ahí.' };
  }
}

/** Abre el menú "Compartir" del teléfono con el archivo (WhatsApp, Drive, correo…). */
export async function shareFile(fileName: string, blob: Blob, options: { title: string; text?: string }): Promise<void> {
  const name = safeFileName(fileName);
  if (Capacitor.isNativePlatform()) {
    const data = await blobToBase64(blob);
    const { uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    await Share.share({ title: options.title, text: options.text, files: [uri], dialogTitle: options.title });
    return;
  }
  const file = new File([blob], name, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: options.title, text: options.text });
    return;
  }
  throw new Error('Compartir no está disponible en este navegador');
}

/** Abre el selector de archivos y devuelve el archivo elegido. */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}
