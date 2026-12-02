import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { getMeta, setMeta } from '../db/db';
import { visibleData } from '../db/visible';
import { ACHIEVEMENTS, announce, evaluate, nextAnnouncement, useAnnouncement } from '../lib/achievements';
import { playAchievementSound } from '../lib/sounds';
import { Confetti } from './motion';

export const UNLOCKED_KEY = 'achievements.unlocked';
const SEEN_KEY = 'achievements.seen';

/** Vigila los datos y anuncia los logros recién desbloqueados. */
export function AchievementWatcher() {
  const evaluated = useLiveQuery(async () => {
    const { goals, items, movements } = await visibleData(); // las metas ocultas no cuentan
    return evaluate({ goals, items, movements });
  });

  useEffect(() => {
    if (!evaluated) return;
    (async () => {
      const stored = await getMeta<Record<string, number> | null>(UNLOCKED_KEY, null);
      const seen = await getMeta<string[] | null>(SEEN_KEY, null);
      const unlocked = evaluated.filter((a) => a.unlocked);
      const now = Date.now();
      const allIds = evaluated.map((a) => a.id);
      if (stored === null) {
        // Primera vez: se registran sin anunciar (datos anteriores a esta función).
        await setMeta(UNLOCKED_KEY, Object.fromEntries(unlocked.map((a) => [a.id, now])));
        await setMeta(SEEN_KEY, allIds);
        return;
      }
      // Logros nuevos de una actualización de la app que ya estaban cumplidos: se registran en silencio.
      // Si aún no hay lista de "vistos" (versión anterior de la app), se conocían los 20 logros originales.
      const known = new Set(seen ?? ACHIEVEMENTS.slice(0, 20).map((a) => a.id));
      const pending = unlocked.filter((a) => !stored[a.id]);
      const silent = pending.filter((a) => !known.has(a.id));
      const fresh = pending.filter((a) => !silent.includes(a));
      if (seen === null || allIds.some((id) => !known.has(id))) await setMeta(SEEN_KEY, allIds);
      if (!pending.length) return;
      await setMeta(UNLOCKED_KEY, { ...stored, ...Object.fromEntries(pending.map((a) => [a.id, now])) });
      if (fresh.length) announce(fresh);
    })();
  }, [evaluated]);

  const current = useAnnouncement();
  useEffect(() => {
    if (!current) return;
    void playAchievementSound();
    const t = window.setTimeout(nextAnnouncement, 3800);
    return () => window.clearTimeout(t);
  }, [current]);

  if (!current) return null;
  return (
    <>
      <Confetti pieces={40} />
      <div className="achievement-toast" key={current.id} role="status" onClick={nextAnnouncement}>
        <span className="achievement-toast-emoji">{current.emoji}</span>
        <span>
          <small>¡Logro desbloqueado!</small>
          <strong>{current.title}</strong>
        </span>
      </div>
    </>
  );
}
