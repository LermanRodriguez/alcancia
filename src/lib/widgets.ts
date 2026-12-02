// Puente con los widgets nativos de Android (android/.../WidgetBridgePlugin.java).
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { getMeta, setMeta } from '../db/db';

export interface WidgetGoal {
  id: number;
  name: string;
  emoji: string;
  color: string;
  pct: number;
  detail: string;
}

export interface WidgetAction {
  action: 'open' | 'goal' | 'deposit';
  goalId: number;
}

interface AlcanciaWidgetsPlugin {
  update(options: { goals: WidgetGoal[] }): Promise<void>;
  consumeLaunchAction(): Promise<Partial<WidgetAction>>;
  addListener(event: 'widgetAction', cb: (a: WidgetAction) => void): Promise<PluginListenerHandle>;
}

const Widgets = registerPlugin<AlcanciaWidgetsPlugin>('AlcanciaWidgets');
const SHOW_AMOUNTS_KEY = 'widgets.showAmounts';

export const widgetsSupported = () => Capacitor.getPlatform() === 'android';

export async function getWidgetShowAmounts(): Promise<boolean> {
  return getMeta<boolean>(SHOW_AMOUNTS_KEY, false);
}

export async function setWidgetShowAmounts(on: boolean): Promise<void> {
  await setMeta(SHOW_AMOUNTS_KEY, on);
}

let lastPayload = '';

/** Envía el resumen de metas a los widgets (solo si cambió). */
export async function syncWidgets(goals: WidgetGoal[]): Promise<void> {
  if (!widgetsSupported()) return;
  const payload = JSON.stringify(goals);
  if (payload === lastPayload) return;
  lastPayload = payload;
  try {
    await Widgets.update({ goals });
  } catch (err) {
    console.warn('No se pudieron actualizar los widgets', err);
  }
}

/** Acción con la que se abrió la app desde un widget (si la hay). */
export async function consumeLaunchAction(): Promise<WidgetAction | null> {
  if (!widgetsSupported()) return null;
  try {
    const r = await Widgets.consumeLaunchAction();
    return r.action ? { action: r.action, goalId: r.goalId ?? -1 } : null;
  } catch {
    return null;
  }
}

export function onWidgetAction(cb: (a: WidgetAction) => void): () => void {
  if (!widgetsSupported()) return () => {};
  const handle = Widgets.addListener('widgetAction', cb);
  return () => {
    void handle.then((h) => h.remove());
  };
}
