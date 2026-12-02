import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { usePersistentState } from '../lib/draft';
import { togglePrivacy, usePrivacy } from '../lib/privacy';
import { useAuth } from '../auth/AuthContext';
import { visibleData } from '../db/visible';
import { balanceOf, pendingTotal, reorderGoals, setGoalHidden, setGoalPinned, undoHideGoals } from '../db/repo';
import { GoalReorder } from '../components/GoalReorder';
import { useChallengesEnabled } from '../lib/challengesToggle';
import { GoalFormModal } from '../components/GoalForm';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { AnimatedNumber, stagger } from '../components/motion';
import { ProgressBar, useToast } from '../components/ui';
import { BackupReminder } from '../components/BackupReminder';
import { pushBackHandler } from '../lib/back';
import { daysLeftLabel, deadlinePlan } from '../lib/deadline';
import { money, percent } from '../lib/format';
import { playAction } from '../lib/sounds';
import { offerUndo } from '../lib/undo';
import { errorMessage } from '../lib/validation';

const LONG_PRESS_MS = 450;

export function GoalsPage({
  onOpen,
  onSettings,
  onStats,
  onAchievements,
  onChallenges,
}: {
  onOpen: (id: number) => void;
  onSettings: () => void;
  onStats: () => void;
  onAchievements: () => void;
  onChallenges: () => void;
}) {
  const challengesOn = useChallengesEnabled();
  const { user } = useAuth();
  const privacy = usePrivacy();
  const toast = useToast();
  const [creating, setCreating] = usePersistentState('goals:creating', false);
  const [showArchived, setShowArchived] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [reordering, setReordering] = useState(false);
  const selecting = selected.size > 0;
  const press = useRef<{ timer: number; x: number; y: number; fired: boolean }>({ timer: 0, x: 0, y: 0, fired: false });

  const data = useLiveQuery(async () => {
    const { goals, items, movements } = await visibleData(); // las metas ocultas no aparecen aquí
    return goals // ya vienen en el orden del usuario (ancladas primero)
      .map((g) => {
        const total = pendingTotal(items.filter((i) => i.goalId === g.id));
        const saved = balanceOf(movements.filter((m) => m.goalId === g.id));
        return { goal: g, total, saved };
      });
  });

  const active = data?.filter((d) => !d.goal.archived) ?? [];
  const archived = data?.filter((d) => d.goal.archived) ?? [];
  const list = showArchived ? archived : active;
  const selectedGoals = (data ?? []).filter((d) => selected.has(d.goal.id!)).map((d) => d.goal);
  const allPinned = selectedGoals.length > 0 && selectedGoals.every((g) => g.pinned);

  // El botón "atrás" de Android cancela la selección.
  useEffect(() => {
    if (!selecting) return;
    return pushBackHandler(() => setSelected(new Set()));
  }, [selecting]);

  // ...y también sale del modo "ordenar".
  useEffect(() => {
    if (!reordering) return;
    return pushBackHandler(() => setReordering(false));
  }, [reordering]);

  const saveOrder = async (ids: number[]) => {
    try {
      await reorderGoals(ids);
      playAction('check');
    } catch (err) {
      toast.show(errorMessage(err));
    }
  };

  const toggle = (id: number) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const startPress = (id: number, e: React.PointerEvent) => {
    window.clearTimeout(press.current.timer);
    press.current = {
      x: e.clientX,
      y: e.clientY,
      fired: false,
      timer: window.setTimeout(() => {
        press.current.fired = true;
        navigator.vibrate?.(25);
        toggle(id);
      }, LONG_PRESS_MS),
    };
  };
  const cancelPress = () => window.clearTimeout(press.current.timer);

  const hideSelected = async () => {
    const ids = [...selected];
    try {
      for (const id of ids) await setGoalHidden(id, true);
      playAction('delete');
      setSelected(new Set());
      offerUndo(ids.length === 1 ? 'Meta oculta · está en Configuración › Metas ocultas' : `${ids.length} metas ocultas`, () => undoHideGoals(ids));
    } catch (err) {
      toast.show(errorMessage(err));
    }
  };

  const pinSelected = async () => {
    const pin = !allPinned;
    try {
      for (const g of selectedGoals) await setGoalPinned(g.id!, pin);
      playAction(pin ? 'check' : 'uncheck');
      toast.show(pin ? '📌 Anclada arriba' : 'Ya no está anclada');
      setSelected(new Set());
    } catch (err) {
      toast.show(errorMessage(err));
    }
  };

  return (
    <div className="page">
      {reordering ? (
        <header className="topbar selection-bar" role="toolbar" aria-label="Ordenar metas">
          <strong className="selection-count">
            <Icon name="sort" size={18} /> Ordenar metas
          </strong>
          <button className="selection-action is-primary" onClick={() => setReordering(false)}>
            <Icon name="check" size={18} /> Listo
          </button>
        </header>
      ) : selecting ? (
        <header className="topbar selection-bar" role="toolbar" aria-label="Acciones de las metas seleccionadas">
          <button className="icon-btn" onClick={() => setSelected(new Set())} aria-label="Cancelar selección">
            <Icon name="close" />
          </button>
          <strong className="selection-count">
            {selected.size} {selected.size === 1 ? 'seleccionada' : 'seleccionadas'}
          </strong>
          <div className="row-gap">
            <button className="selection-action" onClick={pinSelected}>
              <Icon name="pin" size={18} /> {allPinned ? 'Desanclar' : 'Anclar'}
            </button>
            <button className="selection-action" onClick={hideSelected}>
              <Icon name="eyeOff" size={18} /> Ocultar
            </button>
          </div>
        </header>
      ) : (
        <header className="topbar">
          <div className="brand">
            <Logo size={30} />
            <span>Alcancía</span>
          </div>
          <div className="row-gap">
            <button
              className={`icon-btn privacy-btn ${privacy ? 'is-on' : ''}`}
              onClick={togglePrivacy}
              aria-label={privacy ? 'Mostrar montos' : 'Ocultar montos'}
              aria-pressed={privacy}
            >
              <Icon name={privacy ? 'eyeOff' : 'eye'} />
            </button>
            {challengesOn && (
              <button className="icon-btn" onClick={onChallenges} aria-label="Retos">
                <Icon name="game" />
              </button>
            )}
            <button className="icon-btn" onClick={onAchievements} aria-label="Logros">
              <Icon name="trophy" />
            </button>
            <button className="icon-btn" onClick={onStats} aria-label="Estadísticas">
              <Icon name="chart" />
            </button>
            <button className="icon-btn" onClick={onSettings} aria-label="Configuración">
              <Icon name="settings" />
            </button>
          </div>
        </header>
      )}

      <section className="hero">
        <p className="muted">
          Hola, {user?.username} <span className="wave" aria-hidden="true">👋</span>
        </p>
        <h1>{showArchived ? 'Metas archivadas' : 'Tus metas de ahorro'}</h1>
      </section>

      {!showArchived && !selecting && !reordering && <BackupReminder onToast={toast.show} />}

      {data && active.length === 0 && !showArchived && (
        <div className="empty stagger">
          <Icon name="target" size={40} />
          <h3>{archived.length ? 'No tienes metas activas' : 'Aún no tienes metas'}</h3>
          <p className="muted">Crea una meta, define lo que necesitas comprar y empieza a registrar tus ahorros.</p>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            Crear meta
          </button>
        </div>
      )}

      {reordering && (
        <>
          <p className="small muted select-hint">Arrastra desde ⠿ (o usa las flechas). Las ancladas 📌 siempre van arriba.</p>
          <GoalReorder goals={active.map((d) => d.goal)} onChange={saveOrder} />
        </>
      )}

      {list.length > 0 && !selecting && !reordering && (
        <div className="goals-tools">
          <p className="small muted select-hint">💡 Mantén presionada una meta para anclarla u ocultarla</p>
          {!showArchived && active.length > 1 && (
            <button className="link-btn" onClick={() => setReordering(true)}>
              <Icon name="sort" size={16} /> Ordenar
            </button>
          )}
        </div>
      )}

      {!reordering && (
      <ul className="goal-list" key={showArchived ? 'archived' : 'active'}>
        {list.map(({ goal, total, saved }, index) => {
          const pct = percent(saved, total);
          const plan = deadlinePlan(goal.deadline, goal.createdAt, total, saved);
          const isSelected = selected.has(goal.id!);
          return (
            <li key={goal.id} className="stagger" style={stagger(index)}>
              <button
                className={`goal-card ${isSelected ? 'is-selected' : ''}`}
                style={{ '--goal': goal.color } as CSSProperties}
                aria-pressed={selecting ? isSelected : undefined}
                onClick={() => {
                  if (press.current.fired) {
                    press.current.fired = false; // el toque largo ya seleccionó
                    return;
                  }
                  if (selecting) toggle(goal.id!);
                  else onOpen(goal.id!);
                }}
                onPointerDown={(e) => startPress(goal.id!, e)}
                onPointerUp={cancelPress}
                onPointerLeave={cancelPress}
                onPointerCancel={cancelPress}
                onContextMenu={(e) => e.preventDefault()}
                onPointerMove={(e) => {
                  if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10) cancelPress();
                  const r = e.currentTarget.getBoundingClientRect();
                  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
                  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
                }}
              >
                {isSelected && (
                  <span className="select-check" aria-hidden="true">
                    <Icon name="check" size={16} />
                  </span>
                )}
                <div className="goal-card-head">
                  <span className="goal-avatar">{goal.emoji}</span>
                  <div className="goal-card-title">
                    <h3>
                      {goal.pinned && <span className="pin-badge" aria-label="Anclada">📌</span>}
                      {goal.name}
                    </h3>
                    {plan && plan.status !== 'done' && (
                      <span className={`small ${plan.status === 'overdue' ? 'text-danger' : 'muted'}`}>⏳ {daysLeftLabel(plan.daysLeft)}</span>
                    )}
                    {!plan && goal.description && <span className="muted small clamp">{goal.description}</span>}
                  </div>
                  <span className={`chip ${pct >= 100 ? 'chip-success' : ''}`}>
                    <AnimatedNumber value={pct} format={(n) => `${n}%`} />
                  </span>
                </div>
                <ProgressBar value={pct} />
                <div className="goal-card-foot">
                  <span>
                    <strong>
                      <AnimatedNumber value={saved} format={money} />
                    </strong>
                    <span className="muted"> de {money(total)}</span>
                  </span>
                  <span className="muted small">{pct >= 100 ? '¡Cumplida! 🎉' : `Faltan ${money(Math.max(0, total - saved))}`}</span>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
      )}

      {(archived.length > 0 || showArchived) && !selecting && !reordering && (
        <button className="link-btn" onClick={() => setShowArchived((s) => !s)}>
          <Icon name="archive" size={16} /> {showArchived ? 'Ver metas activas' : `Ver archivadas (${archived.length})`}
        </button>
      )}

      {data && active.length > 0 && !showArchived && !selecting && !reordering && (
        <button className="fab" onClick={() => setCreating(true)} aria-label="Nueva meta">
          <Icon name="plus" size={24} />
        </button>
      )}

      {creating && <GoalFormModal onClose={() => setCreating(false)} onSaved={onOpen} />}
      {toast.node}
    </div>
  );
}
