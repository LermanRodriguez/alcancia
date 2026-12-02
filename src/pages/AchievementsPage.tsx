import { useLiveQuery } from 'dexie-react-hooks';
import { getMeta } from '../db/db';
import { visibleData } from '../db/visible';
import { UNLOCKED_KEY } from '../components/AchievementWatcher';
import { Icon } from '../components/Icon';
import { AnimatedNumber, stagger } from '../components/motion';
import { evaluate } from '../lib/achievements';

const dateFmt = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });

export function AchievementsPage({ onBack }: { onBack: () => void }) {
  const data = useLiveQuery(async () => {
    const [{ goals, items, movements }, unlockedAt] = await Promise.all([visibleData(), getMeta<Record<string, number>>(UNLOCKED_KEY, {})]);
    return { list: evaluate({ goals, items, movements }), unlockedAt };
  });

  const list = data?.list ?? [];
  const done = list.filter((a) => a.unlocked).length;
  const pct = list.length ? Math.round((done / list.length) * 100) : 0;
  // Primero los desbloqueados, luego los más cercanos a lograrse.
  const sorted = [...list].sort((a, b) => Number(b.unlocked) - Number(a.unlocked) || b.current / b.target - a.current / a.target);

  return (
    <div className="page">
      <header className="topbar">
        <button className="icon-btn" onClick={onBack} aria-label="Volver">
          <Icon name="back" />
        </button>
        <h2 className="topbar-title">Logros</h2>
        <span className="icon-btn-spacer" />
      </header>

      <section className="card achievements-hero stagger" style={stagger(0)}>
        <div className="ring" style={{ background: `conic-gradient(var(--accent) ${pct * 3.6}deg, var(--surface-2) 0)` }}>
          <span>
            <AnimatedNumber value={pct} format={(n) => `${n}%`} />
          </span>
        </div>
        <div>
          <strong className="achievements-count">
            {done} de {list.length}
          </strong>
          <p className="muted small">logros desbloqueados. ¡Sigue ahorrando para conseguirlos todos! 🏅</p>
        </div>
      </section>

      <ul className="achievement-grid">
        {sorted.map((a, i) => (
          <li key={a.id} className={`achievement card stagger ${a.unlocked ? 'unlocked' : 'locked'}`} style={stagger(i + 1)}>
            <span className="achievement-emoji" aria-hidden="true">
              {a.emoji}
            </span>
            <strong>{a.title}</strong>
            <span className="small muted">{a.description}</span>
            {a.unlocked ? (
              <span className="achievement-date">
                <Icon name="check" size={14} /> {data?.unlockedAt[a.id] ? dateFmt.format(data.unlockedAt[a.id]) : 'Desbloqueado'}
              </span>
            ) : a.target > 1 ? (
              <span className="achievement-progress" aria-label={`Progreso ${a.current} de ${a.target}`}>
                <span style={{ width: `${(a.current / a.target) * 100}%` }} />
              </span>
            ) : (
              <span className="achievement-date muted">
                <Icon name="lock" size={14} /> Bloqueado
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
