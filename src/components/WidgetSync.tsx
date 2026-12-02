import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { getMeta } from '../db/db';
import { visibleData } from '../db/visible';
import { balanceOf, pendingTotal } from '../db/repo';
import { moneyReal, percent } from '../lib/format';
import { usePrivacy } from '../lib/privacy';
import { syncWidgets, widgetsSupported, type WidgetGoal } from '../lib/widgets';

/**
 * Mientras la app está desbloqueada, mantiene actualizado el resumen que ven los widgets.
 * Por defecto NO incluye montos (solo nombre, emoji y %); el usuario puede activarlos en Configuración.
 * En modo privado nunca se envían montos.
 */
export function WidgetSync() {
  const privacy = usePrivacy();
  const data = useLiveQuery(async () => {
    if (!widgetsSupported()) return null;
    const [{ goals, items, movements }, showAmounts] = await Promise.all([visibleData(), getMeta<boolean>('widgets.showAmounts', false)]);
    const active = goals.filter((g) => !g.archived);
    return { goals: active, items, movements, showAmounts };
  });

  useEffect(() => {
    if (!data) return;
    const withAmounts = data.showAmounts && !privacy;
    const summary: WidgetGoal[] = data.goals.map((g) => {
      const total = pendingTotal(data.items.filter((i) => i.goalId === g.id));
      const saved = balanceOf(data.movements.filter((m) => m.goalId === g.id));
      const pct = percent(saved, total);
      const done = total > 0 && saved >= total;
      let detail: string;
      if (total === 0) detail = 'Agrega tu presupuesto';
      else if (done) detail = '¡Meta cumplida! 🎉';
      else if (withAmounts) detail = `Faltan ${moneyReal(total - saved)}`;
      else detail = pct >= 75 ? '¡Ya casi! 🔥' : pct >= 40 ? 'Vas muy bien 💪' : 'Paso a paso 🌱';
      return { id: g.id!, name: g.name, emoji: g.emoji, color: g.color, pct, detail };
    });
    const t = window.setTimeout(() => void syncWidgets(summary), 400);
    return () => window.clearTimeout(t);
  }, [data, privacy]);

  return null;
}
