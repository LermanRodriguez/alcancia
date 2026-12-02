import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { db } from '../db/db';
import { visibleData } from '../db/visible';
import {
  addBudgetItem,
  addMovement,
  balanceOf,
  deleteBudgetItem,
  deleteMovement,
  normalizeGoal,
  pendingTotal,
  restoreBudgetItem,
  restoreFromTrash,
  transferBetweenGoals,
  trashGoal,
  restoreMovement,
  setGoalArchived,
  setGoalHidden,
  setGoalPinned,
  undoHideGoals,
  setPurchased,
  syncGoalCompletion,
  updateBudgetItem,
  updateMovement,
} from '../db/repo';
import type { BudgetItem, FieldDef, Goal, Movement, MovementType } from '../db/types';
import { GoalFormModal } from '../components/GoalForm';
import { Icon } from '../components/Icon';
import { AnimatedNumber, Confetti, MoneyPop, stagger } from '../components/motion';
import { displayValue, RecordFields } from '../components/RecordFields';
import { ShareAchievementModal } from '../components/ShareAchievement';
import { ConfirmDialog, Form, Modal, parseAmount, ProgressBar, useToast } from '../components/ui';
import { goalToCSV } from '../lib/csv';
import { daysLeftLabel, deadlinePlan } from '../lib/deadline';
import { stampedName } from '../lib/files';
import { useFileExport } from '../components/ExportResult';
import { formatDate, groupDigits, money, percent, signedMoney, todayISO } from '../lib/format';
import { offerUndo } from '../lib/undo';
import { playAction } from '../lib/sounds';
import { clearDrafts, usePersistentState } from '../lib/draft';
import { DateField } from '../components/DateWheel';
import { cleanText, errorMessage, ValidationError } from '../lib/validation';
import { inTimeLabel, projectGoal } from '../lib/projection';
import { applyRoundup, roundupSuggestion } from '../db/challenges';
import { useChallengesEnabled } from '../lib/challengesToggle';
import { ComboInput } from '../components/RecordFields';
import type { AchievementImageData } from '../lib/achievementImage';

type Tab = 'movements' | 'budget' | 'locations';
type MovementEditor = { mode: 'new'; type: MovementType } | { mode: 'edit'; movement: Movement };
type BudgetEditor = { mode: 'new' } | { mode: 'edit'; item: BudgetItem };
type TypeFilter = 'all' | MovementType;

function daysSince(ts: number, until: number): number {
  return Math.max(1, Math.round((until - ts) / 86_400_000));
}

export function GoalPage({ goalId, onBack, onStats }: { goalId: number; onBack: () => void; onStats: () => void }) {
  const { user } = useAuth();
  const d = `goal:${goalId}:`;
  const [tab, setTab] = usePersistentState<Tab>(d + 'tab', 'movements');
  const [movementEditor, setMovementEditor] = usePersistentState<MovementEditor | null>(d + 'movementEditor', null);
  const [budgetEditor, setBudgetEditor] = usePersistentState<BudgetEditor | null>(d + 'budgetEditor', null);
  const [editingGoal, setEditingGoal] = usePersistentState(d + 'editingGoal', false);
  const [deletingGoal, setDeletingGoal] = useState(false);
  const [transferOpen, setTransferOpen] = usePersistentState(d + 'transferOpen', false);
  const [transferView, setTransferView] = useState<Movement | null>(null);
  const challengesOn = useChallengesEnabled();
  const [roundup, setRoundup] = useState<
    (NonNullable<Awaited<ReturnType<typeof roundupSuggestion>>> & { original: number; location: string; date: string }) | null
  >(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareData, setShareData] = useState<AchievementImageData | null>(null);
  const toast = useToast();
  const files = useFileExport();
  const [pop, setPop] = useState<{ id: number; text: string; tone: 'in' | 'out' } | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const prevPct = useRef<number | null>(null);

  // Filtros de movimientos
  const [query, setQuery] = usePersistentState(d + 'query', '');
  const [typeFilter, setTypeFilter] = usePersistentState<TypeFilter>(d + 'typeFilter', 'all');
  const [from, setFrom] = usePersistentState(d + 'from', '');
  const [to, setTo] = usePersistentState(d + 'to', '');
  const [showFilters, setShowFilters] = usePersistentState(d + 'showFilters', false);

  const data = useLiveQuery(async () => {
    const [goal, items, movements, fields] = await Promise.all([
      db.goals.get(goalId),
      db.budgetItems.where('goalId').equals(goalId).sortBy('order'),
      db.movements.where('goalId').equals(goalId).toArray(),
      db.fields.orderBy('order').toArray(),
    ]);
    movements.sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date.localeCompare(b.date)));
    return { goal: goal ? normalizeGoal(goal) : null, items, movements, fields };
  }, [goalId]);

  // Ubicaciones usadas en todas las metas (para el desplegable).
  const allLocations = useLiveQuery(async () => (await visibleData()).movements.map((m) => m.location).filter(Boolean));

  const total = data ? pendingTotal(data.items) : 0;
  const saved = data ? balanceOf(data.movements) : 0;
  const pctNow = data?.goal ? percent(saved, total) : null;
  const completed = pctNow !== null && pctNow >= 100 && total > 0;

  const buildShare = (goal: Goal): AchievementImageData => {
    const done = goal.completedAt ?? Date.now();
    return {
      goalName: goal.name,
      emoji: goal.emoji,
      color: goal.color,
      amount: saved,
      days: daysSince(goal.createdAt, done),
      completedAt: done,
      username: user?.username ?? '',
    };
  };

  // Registrar la fecha de cumplimiento y celebrar cuando se completa.
  useEffect(() => {
    if (pctNow === null) return;
    void syncGoalCompletion(goalId, completed);
    const before = prevPct.current;
    prevPct.current = pctNow;
    if (before !== null && before < 100 && completed) {
      setCelebrating(true);
      playAction('complete');
      const t1 = window.setTimeout(() => setCelebrating(false), 3600);
      const t2 = window.setTimeout(() => data?.goal && setShareData(buildShare({ ...data.goal, completedAt: Date.now() })), 1800);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pctNow, completed, goalId]);

  const showPop = (type: MovementType, amount: number) => {
    playAction(type === 'deposit' ? 'deposit' : 'withdrawal');
    const id = Date.now();
    setPop({ id, text: signedMoney(amount, type === 'withdrawal'), tone: type === 'deposit' ? 'in' : 'out' });
    window.setTimeout(() => setPop((p) => (p?.id === id ? null : p)), 1700);
  };

  const locations = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of data?.movements ?? []) {
      const key = m.location || 'Sin ubicación';
      map.set(key, (map.get(key) ?? 0) + (m.type === 'deposit' ? m.amount : -m.amount));
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [data?.movements]);

  const filteredMovements = useMemo(() => {
    const q = cleanText(query).toLowerCase();
    return (data?.movements ?? []).filter(
      (m) =>
        (typeFilter === 'all' || m.type === typeFilter) &&
        (!from || m.date >= from) &&
        (!to || m.date <= to) &&
        (!q ||
          m.concept.toLowerCase().includes(q) ||
          m.location.toLowerCase().includes(q) ||
          Object.values(m.extra).some((v) => String(v).toLowerCase().includes(q))),
    );
  }, [data?.movements, query, typeFilter, from, to]);

  if (data === undefined) return <div className="page" />;
  if (!data.goal || data.goal.hidden || data.goal.deletedAt) {
    // Una meta oculta o en la papelera no se puede abrir (por ejemplo, desde un widget o una pantalla restaurada).
    return (
      <div className="page">
        <div className="empty">
          <h3>{data.goal?.deletedAt ? 'Esta meta está en la papelera' : data.goal?.hidden ? 'Esta meta está oculta' : 'Esta meta ya no existe'}</h3>
          <button className="btn btn-primary" onClick={onBack}>
            Volver
          </button>
        </div>
      </div>
    );
  }

  const { goal, items, movements, fields } = data;
  const budgetFields = fields.filter((f) => f.table === 'budget' && f.visible);
  const movementFields = fields.filter((f) => f.table === 'movements' && f.visible);
  const purchasedTotal = items.reduce((s, i) => s + (i.purchased ? i.amount : 0), 0);
  const missing = Math.max(0, total - saved);
  const pct = pctNow ?? 0;
  const knownLocations = allLocations ?? [];
  const plan = deadlinePlan(goal.deadline, goal.createdAt, total, saved);
  const filtersActive = !!(cleanText(query) || typeFilter !== 'all' || from || to);
  const filteredBalance = balanceOf(filteredMovements);

  const projection = goal.projection ? projectGoal(movements, total, saved, goal.deadline) : null;

  const removeMovement = async (m: Movement) => {
    const removed = await deleteMovement(m.id!);
    playAction('delete');
    if (removed.length)
      offerUndo(m.transferId ? 'Transferencia eliminada en ambas metas' : `Movimiento "${m.concept}" eliminado`, () => restoreMovement(removed));
  };
  const removeItem = async (i: BudgetItem) => {
    const snapshot = await deleteBudgetItem(i.id!);
    playAction('delete');
    if (snapshot) offerUndo(`"${snapshot.name}" eliminado`, () => restoreBudgetItem(snapshot));
  };
  const exportCSV = async () => {
    setMenuOpen(false);
    try {
      await files.exportFile(stampedName(goal.name, 'csv'), goalToCSV(goal, items, movements, fields), `Exportar ${goal.name}`);
    } catch (e) {
      toast.show(errorMessage(e));
    }
  };

  return (
    <div className="page" style={{ '--goal': goal.color } as CSSProperties}>
      <header className="topbar">
        <button className="icon-btn" onClick={onBack} aria-label="Volver">
          <Icon name="back" />
        </button>
        <h2 className="topbar-title">
          <span aria-hidden="true">{goal.emoji}</span> {goal.name}
        </h2>
        <div className="row-gap">
          <button className="icon-btn" onClick={onStats} aria-label="Estadísticas de esta meta">
            <Icon name="chart" />
          </button>
          <div className="menu-wrap">
            <button className="icon-btn" onClick={() => setMenuOpen((o) => !o)} aria-label="Más opciones" aria-expanded={menuOpen}>
              <Icon name="more" />
            </button>
            {menuOpen && (
              <>
                <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
                <div className="menu" role="menu">
                  <MenuItem icon="edit" onClick={() => (setMenuOpen(false), setEditingGoal(true))}>
                    Editar meta
                  </MenuItem>
                  <MenuItem
                    icon="pin"
                    onClick={async () => {
                      setMenuOpen(false);
                      await setGoalPinned(goalId, !goal.pinned);
                      playAction(goal.pinned ? 'uncheck' : 'check');
                      toast.show(goal.pinned ? 'Ya no está anclada' : '📌 Anclada arriba en tus metas');
                    }}
                  >
                    {goal.pinned ? 'Desanclar' : 'Anclar arriba'}
                  </MenuItem>
                  <MenuItem
                    icon="eyeOff"
                    onClick={async () => {
                      setMenuOpen(false);
                      await setGoalHidden(goalId, true);
                      playAction('delete');
                      offerUndo('Meta oculta · está en Configuración › Metas ocultas', () => undoHideGoals([goalId]));
                      onBack();
                    }}
                  >
                    Ocultar meta
                  </MenuItem>
                  {completed && (
                    <MenuItem icon="share" onClick={() => (setMenuOpen(false), setShareData(buildShare(goal)))}>
                      Compartir logro
                    </MenuItem>
                  )}
                  {completed && (
                    <MenuItem
                      icon="archive"
                      onClick={async () => {
                        setMenuOpen(false);
                        try {
                          await setGoalArchived(goalId, !goal.archived);
                          toast.show(goal.archived ? 'Meta restaurada' : 'Meta archivada');
                          if (!goal.archived) onBack();
                        } catch (e) {
                          toast.show(errorMessage(e));
                        }
                      }}
                    >
                      {goal.archived ? 'Desarchivar' : 'Archivar meta'}
                    </MenuItem>
                  )}
                  <MenuItem icon="download" onClick={exportCSV}>
                    Exportar a Excel (CSV)
                  </MenuItem>
                  <MenuItem icon="trash" danger onClick={() => (setMenuOpen(false), setDeletingGoal(true))}>
                    Eliminar meta
                  </MenuItem>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {goal.description && <p className="muted goal-desc">{goal.description}</p>}

      <section className={`summary card stagger ${celebrating ? 'celebrate' : ''}`} style={stagger(0)} aria-label="Resumen">
        <div className="summary-grid">
          <div>
            <span className="label">Total a reunir</span>
            <strong>
              <AnimatedNumber value={total} format={money} />
            </strong>
          </div>
          <div>
            <span className="label">Reunido</span>
            <strong className="text-success">
              <AnimatedNumber value={saved} format={money} />
            </strong>
          </div>
          <div>
            <span className="label">Faltan</span>
            <strong className={missing > 0 ? 'text-danger' : 'text-success'}>
              <AnimatedNumber value={missing} format={money} />
            </strong>
          </div>
        </div>
        <ProgressBar value={pct} />
        <p className="small muted center">
          {total === 0 ? 'Agrega artículos al presupuesto para calcular tu meta' : completed ? '¡Meta cumplida! 🎉' : `${pct}% completado`}
        </p>
        {completed && (
          <button className="btn btn-primary block" onClick={() => setShareData(buildShare(goal))}>
            <Icon name="share" size={18} /> Presumir mi logro
          </button>
        )}
      </section>

      {plan && plan.status !== 'done' && (
        <section className={`deadline-card card stagger status-${plan.status}`} style={stagger(1)}>
          <div className="deadline-head">
            <span className="row-gap">
              <Icon name="calendar" size={18} /> <strong>{daysLeftLabel(plan.daysLeft)}</strong>
            </span>
            {total > 0 && (
              <span className={`chip ${plan.status === 'ahead' ? 'chip-success' : 'chip-danger'}`}>
                {plan.status === 'ahead' ? 'Vas al día 💪' : plan.status === 'behind' ? 'Vas atrasado' : 'Fecha vencida'}
              </span>
            )}
          </div>
          {plan.status === 'overdue' ? (
            <p className="small muted">La fecha límite ({formatDate(goal.deadline)}) ya pasó. Puedes cambiarla desde "Editar meta".</p>
          ) : total === 0 ? (
            <p className="small muted">Límite: {formatDate(goal.deadline)}. Agrega artículos al presupuesto y te diremos cuánto ahorrar por día.</p>
          ) : (
            <div className="deadline-grid">
              <div>
                <span className="label">Por día</span>
                <strong>{money(plan.perDay)}</strong>
              </div>
              <div>
                <span className="label">Por semana</span>
                <strong>{money(plan.perWeek)}</strong>
              </div>
              <div>
                <span className="label">Límite</span>
                <strong>{formatDate(goal.deadline)}</strong>
              </div>
            </div>
          )}
        </section>
      )}

      {projection && projection.status !== 'done' && <ProjectionCard projection={projection} hasDeadline={!!goal.deadline} />}

      <div className="actions-row stagger" style={stagger(2)}>
        <button className="btn btn-success" onClick={() => setMovementEditor({ mode: 'new', type: 'deposit' })}>
          <Icon name="plus" size={18} /> Ingresar
        </button>
        <button
          className="btn btn-danger-soft"
          onClick={() => (saved > 0 ? setMovementEditor({ mode: 'new', type: 'withdrawal' }) : toast.show('No hay ahorro para retirar en esta meta'))}
        >
          <Icon name="minus" size={18} /> Retirar
        </button>
      </div>
      <button
        className="btn btn-ghost block transfer-btn stagger"
        style={stagger(2)}
        onClick={() => (saved > 0 ? setTransferOpen(true) : toast.show('No hay ahorro para transferir en esta meta'))}
      >
        <Icon name="transfer" size={18} /> Transferir a otra meta
      </button>

      <nav
        className="tabs sliding stagger"
        role="tablist"
        style={{ ...stagger(3), '--n': 3, '--idx': ['movements', 'budget', 'locations'].indexOf(tab) } as CSSProperties}
      >
        {(
          [
            ['movements', 'Movimientos'],
            ['budget', 'Presupuesto'],
            ['locations', 'Ubicaciones'],
          ] as const
        ).map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>

      <div className="tab-panel" key={tab}>
        {tab === 'movements' && (
          <>
            <div className="search-row">
              <div className="search-input">
                <Icon name="search" size={18} />
                <input
                  type="search"
                  aria-label="Buscar movimientos"
                  placeholder="Buscar por concepto o ubicación"
                  value={query}
                  maxLength={60}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <button
                className={`icon-btn ${showFilters || filtersActive ? 'is-on' : ''}`}
                aria-label="Filtros"
                aria-expanded={showFilters}
                onClick={() => setShowFilters((s) => !s)}
              >
                <Icon name="filter" />
              </button>
            </div>
            {showFilters && (
              <div className="filters card">
                <div
                  className="segmented sliding"
                  style={{ '--n': 3, '--idx': ['all', 'deposit', 'withdrawal'].indexOf(typeFilter) } as CSSProperties}
                >
                  {(
                    [
                      ['all', 'Todos'],
                      ['deposit', 'Ingresos'],
                      ['withdrawal', 'Retiros'],
                    ] as const
                  ).map(([v, l]) => (
                    <button key={v} type="button" className={typeFilter === v ? 'on-neutral' : ''} onClick={() => setTypeFilter(v)}>
                      {l}
                    </button>
                  ))}
                </div>
                <div className="date-range">
                  <div>
                    <span className="small muted">Desde</span>
                    <DateField value={from} onChange={setFrom} max={to || todayISO()} placeholder="Cualquier fecha" clearable title="Desde" />
                  </div>
                  <div>
                    <span className="small muted">Hasta</span>
                    <DateField value={to} onChange={setTo} min={from || '2000-01-01'} max={todayISO()} placeholder="Cualquier fecha" clearable title="Hasta" />
                  </div>
                </div>
                {filtersActive && (
                  <button
                    className="link-btn"
                    onClick={() => {
                      setQuery('');
                      setTypeFilter('all');
                      setFrom('');
                      setTo('');
                    }}
                  >
                    Limpiar filtros
                  </button>
                )}
              </div>
            )}
            <DataTable
              fields={movementFields}
              rows={filteredMovements}
              empty={filtersActive ? 'Ningún movimiento coincide con la búsqueda.' : 'Aún no hay movimientos. Registra tu primer ahorro.'}
              getValue={(m, f) => (f.builtin ? (m as unknown as Record<string, unknown>)[f.key] : m.extra[f.key])}
              renderAmount={(m) => signedMoney(m.amount, m.type === 'withdrawal')}
              amountClass={(m) => (m.type === 'deposit' ? 'cell-in' : 'cell-out')}
              onRowClick={(m) => (m.transferId ? setTransferView(m) : setMovementEditor({ mode: 'edit', movement: m }))}
              rowClass={(m) => (m.transferId ? 'is-transfer' : '')}
              footerLabel={filtersActive ? `Resultado (${filteredMovements.length})` : 'Acumulado'}
              footerValue={filtersActive ? signedMoney(filteredBalance, filteredBalance < 0) : money(saved)}
            />
          </>
        )}

        {tab === 'budget' && (
          <>
            <DataTable
              fields={budgetFields}
              rows={items}
              empty="Agrega lo que necesitas comprar para calcular el total de tu meta."
              getValue={(i, f) => (f.builtin ? (i as unknown as Record<string, unknown>)[f.key] : i.extra[f.key])}
              renderAmount={(i) => money(i.amount)}
              rowClass={(i) => (i.purchased ? 'is-purchased' : '')}
              leading={(i) => (
                <button
                  type="button"
                  className={`check-btn ${i.purchased ? 'checked' : ''}`}
                  aria-label={i.purchased ? `Desmarcar ${i.name} como comprado` : `Marcar ${i.name} como comprado`}
                  aria-pressed={i.purchased}
                  onClick={(e) => {
                    e.stopPropagation();
                    playAction(i.purchased ? 'uncheck' : 'check');
                    void setPurchased(i.id!, !i.purchased).catch((err) => toast.show(errorMessage(err)));
                  }}
                >
                  <Icon name="check" size={14} />
                </button>
              )}
              onRowClick={(i) => setBudgetEditor({ mode: 'edit', item: i })}
              footerLabel="Pendiente"
              footerValue={money(total)}
            />
            {purchasedTotal > 0 && (
              <p className="small muted center">
                ✅ Ya compraste {money(purchasedTotal)} — no cuenta en el total a reunir.
              </p>
            )}
            <button className="btn btn-ghost block" onClick={() => setBudgetEditor({ mode: 'new' })}>
              <Icon name="plus" size={18} /> Añadir artículo
            </button>
          </>
        )}

        {tab === 'locations' && (
          <section className="card">
            <p className="small muted">¿Dónde está guardado tu dinero de esta meta?</p>
            {locations.length === 0 ? (
              <p className="muted center pad">Sin movimientos todavía.</p>
            ) : (
              <ul className="location-list">
                {locations.map(([name, amount], index) => (
                  <li key={name} className="stagger" style={stagger(index)}>
                    <span className="row-gap">
                      <Icon name="pin" size={18} /> {name}
                    </span>
                    <strong className={amount < 0 ? 'text-danger' : ''}>
                      <AnimatedNumber value={amount} format={money} />
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {movementEditor && (
        <MovementModal
          goalId={goalId}
          editor={movementEditor}
          fields={fields.filter((f) => f.table === 'movements')}
          locations={knownLocations}
          onClose={() => setMovementEditor(null)}
          onSaved={(type, amount, location, date) => {
            showPop(type, amount);
            // Reto de redondeo: si el ingreso no es un monto "redondo", se propone completar la diferencia.
            if (type === 'deposit' && challengesOn) {
              void roundupSuggestion(amount).then((s) => s && setRoundup({ ...s, original: amount, location, date }));
            }
          }}
          onDelete={removeMovement}
        />
      )}
      {budgetEditor && (
        <BudgetModal
          goalId={goalId}
          editor={budgetEditor}
          fields={fields.filter((f) => f.table === 'budget')}
          onClose={() => setBudgetEditor(null)}
          onDelete={removeItem}
        />
      )}
      {editingGoal && <GoalFormModal goal={goal} onClose={() => setEditingGoal(false)} />}
      {transferOpen && (
        <TransferModal
          goal={goal}
          saved={saved}
          locations={locations.filter(([, amount]) => amount > 0).map(([name]) => name)}
          showLocation={movementFields.some((f) => f.key === 'location')}
          onClose={() => setTransferOpen(false)}
          onDone={(amount, toName) => {
            playAction('withdrawal');
            toast.show(`↔ ${money(amount)} transferidos a ${toName}`);
          }}
        />
      )}
      {roundup && (
        <ConfirmDialog
          title="🪙 ¿Redondeamos?"
          tone="success"
          confirmLabel={`Sí, agregar ${money(roundup.extra)}`}
          message={
            <>
              Ingresaste {money(roundup.original)}. Si lo redondeas a <strong>{money(roundup.rounded)}</strong>, los{' '}
              <strong>{money(roundup.extra)}</strong> de diferencia van a {roundup.goal.emoji} {roundup.goal.name}.
            </>
          }
          onConfirm={async () => {
            await applyRoundup(roundup.challenge.id!, roundup.extra, roundup.original, roundup.location, roundup.date);
            playAction('deposit');
            toast.show(`🪙 ${money(roundup.extra)} redondeados a ${roundup.goal.name}`);
          }}
          onClose={() => setRoundup(null)}
        />
      )}
      {transferView && (
        <Modal title="Transferencia entre metas" onClose={() => setTransferView(null)}>
          <div className="transfer-view">
            <span className={`transfer-amount ${transferView.type === 'deposit' ? 'text-success' : 'text-danger'}`}>
              {signedMoney(transferView.amount, transferView.type === 'withdrawal')}
            </span>
            <strong>{transferView.concept.replace(/^↔\s*/, '')}</strong>
            <span className="muted small">
              {formatDate(transferView.date)}
              {transferView.location ? ` · ${transferView.location}` : ''}
            </span>
          </div>
          <p className="small muted">
            Las transferencias no se editan. Si te equivocaste, elimínala (se borra en las dos metas) y hazla de nuevo.
          </p>
          <button
            className="btn btn-ghost danger block"
            onClick={async () => {
              try {
                await removeMovement(transferView);
                setTransferView(null);
              } catch (err) {
                toast.show(errorMessage(err));
              }
            }}
          >
            <Icon name="trash" size={18} /> Eliminar transferencia
          </button>
        </Modal>
      )}
      {deletingGoal && (
        <ConfirmDialog
          title="Eliminar meta"
          message={
            <>
              <strong>{goal.name}</strong> irá a la papelera con todo su presupuesto y movimientos. Podrás restaurarla desde Configuración › Papelera
              durante 30 días; después se borra definitivamente.
            </>
          }
          onConfirm={async () => {
            const name = await trashGoal(goalId);
            playAction('delete');
            if (name) offerUndo(`"${name}" está en la papelera`, () => restoreFromTrash(goalId));
            onBack();
          }}
          onClose={() => setDeletingGoal(false)}
        />
      )}
      {shareData && <ShareAchievementModal data={shareData} onClose={() => setShareData(null)} />}
      {pop && <MoneyPop key={pop.id} text={pop.text} tone={pop.tone} />}
      {celebrating && (
        <>
          <Confetti />
          <div className="toast" role="status">
            ¡Meta cumplida! 🎉 Lo lograste
          </div>
        </>
      )}
      {files.node}
      {toast.node}
    </div>
  );
}

function MenuItem({ icon, danger, onClick, children }: { icon: Parameters<typeof Icon>[0]['name']; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button role="menuitem" className={`menu-item ${danger ? 'danger' : ''}`} onClick={onClick}>
      <Icon name={icon} size={18} /> {children}
    </button>
  );
}

// ---------- Proyección ----------
function ProjectionCard({ projection: p, hasDeadline }: { projection: NonNullable<ReturnType<typeof projectGoal>>; hasDeadline: boolean }) {
  return (
    <section className="projection-card card stagger" style={stagger(1)} aria-label="Proyección">
      <div className="deadline-head">
        <span className="row-gap">
          <Icon name="chart" size={18} /> <strong>Proyección</strong>
        </span>
        {p.status === 'ok' && p.vsDeadline !== null && (
          <span className={`chip ${p.vsDeadline >= 0 ? 'chip-success' : 'chip-danger'}`}>
            {p.vsDeadline >= 0 ? 'Llegas a tiempo' : 'No alcanzas'}
          </span>
        )}
      </div>
      {p.status === 'not-enough' && (
        <p className="small muted">
          Necesitamos un poco más de historial para calcular tu ritmo. Sigue registrando
          {p.daysNeeded > 1 ? ` (${p.daysNeeded} días más)` : ''} 🌱
        </p>
      )}
      {p.status === 'stalled' && (
        <p className="small muted">
          En los últimos días tu ahorro en esta meta no ha crecido{p.perWeek < 0 ? ` (vas ${money(-p.perWeek)} por semana hacia atrás)` : ''}. Haz un
          ingreso y vuelve a calcular 💪
        </p>
      )}
      {p.status === 'ok' && (
        <>
          <p className="projection-eta">
            A este ritmo terminas el <strong>{formatDate(p.etaISO)}</strong> <span className="muted">({inTimeLabel(p.daysToGo)})</span>
          </p>
          <div className="deadline-grid">
            <div>
              <span className="label">Tu ritmo</span>
              <strong>{money(p.perWeek)}/sem</strong>
            </div>
            <div>
              <span className="label">{hasDeadline ? 'Vs. fecha límite' : 'Fecha límite'}</span>
              <strong className={p.vsDeadline !== null ? (p.vsDeadline >= 0 ? 'text-success' : 'text-danger') : ''}>
                {p.vsDeadline === null
                  ? 'Sin fecha'
                  : p.vsDeadline === 0
                    ? 'Justo a tiempo'
                    : `${Math.abs(p.vsDeadline)} días ${p.vsDeadline > 0 ? 'antes' : 'tarde'}`}
              </strong>
            </div>
          </div>
        </>
      )}
      <p className="small muted projection-note">Basado en lo que ahorraste en los últimos 60 días.</p>
    </section>
  );
}

// ---------- Transferir entre metas ----------
function TransferModal({
  goal,
  saved,
  locations,
  showLocation,
  onClose,
  onDone,
}: {
  goal: Goal;
  saved: number;
  locations: string[];
  showLocation: boolean;
  onClose: () => void;
  onDone: (amount: number, toName: string) => void;
}) {
  const k = `transfer:${goal.id}:`;
  const close = () => {
    clearDrafts(k);
    onClose();
  };
  const targets = useLiveQuery(async () => (await visibleData()).goals.filter((g) => g.id !== goal.id && !g.archived), [goal.id]);
  const [toId, setToId] = usePersistentState<number | null>(k + 'to', null);
  const [amount, setAmount] = usePersistentState(k + 'amount', '');
  const [location, setLocation] = usePersistentState(k + 'location', locations[0] ?? '');
  const [date, setDate] = usePersistentState(k + 'date', todayISO());
  const [note, setNote] = usePersistentState(k + 'note', '');
  const target = targets?.find((g) => g.id === toId);

  return (
    <Modal title="Transferir a otra meta" onClose={close}>
      <Form
        submitLabel={target ? `Transferir a ${target.name}` : 'Transferir'}
        onSubmit={async () => {
          if (!target) throw new ValidationError('Elige la meta que recibirá el dinero');
          const value = parseAmount(amount);
          await transferBetweenGoals({ fromGoalId: goal.id!, toGoalId: target.id!, amount: value, location, date, note });
          close();
          onDone(value, target.name);
        }}
      >
        <p className="small muted transfer-available">
          Disponible en {goal.emoji} {goal.name}: <strong>{money(saved)}</strong>
        </p>
        <div className="field">
          <span className="field-label">¿A qué meta?</span>
          {targets && targets.length === 0 ? (
            <p className="small muted">No tienes otras metas activas para recibir el dinero.</p>
          ) : (
            <div className="transfer-targets" role="radiogroup" aria-label="Meta que recibe">
              {targets?.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  role="radio"
                  aria-checked={toId === g.id}
                  className={`transfer-target ${toId === g.id ? 'selected' : ''}`}
                  style={{ '--goal': g.color } as CSSProperties}
                  onClick={() => setToId(g.id!)}
                >
                  <span className="goal-avatar">{g.emoji}</span>
                  <span className="transfer-target-name">{g.name}</span>
                  {toId === g.id && <Icon name="check" size={16} />}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="field">
          <label className="field-label" htmlFor="transfer-amount">
            Valor
          </label>
          <div className="amount-row">
            <input
              id="transfer-amount"
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              value={amount}
              maxLength={17}
              onChange={(e) => setAmount(groupDigits(e.target.value.replace(/\D/g, '')))}
            />
            <button type="button" className="link-btn" onClick={() => setAmount(groupDigits(String(saved)))}>
              Todo
            </button>
          </div>
        </div>
        {showLocation && (
          <div className="field">
            <label className="field-label" htmlFor="transfer-location">
              Ubicación del dinero
            </label>
            <ComboInput id="transfer-location" value={location} onChange={setLocation} options={locations} maxLength={60} placeholder="Nequi, efectivo, alcancía" />
          </div>
        )}
        <div className="field">
          <span className="field-label">Fecha</span>
          <DateField value={date} onChange={setDate} max={todayISO()} title="Fecha de la transferencia" />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="transfer-note">
            Nota (opcional)
          </label>
          <input
            id="transfer-note"
            autoComplete="off"
            autoCapitalize="sentences"
            value={note}
            maxLength={30}
            placeholder="Ej: me sobró de la moto"
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </Form>
    </Modal>
  );
}

// ---------- Tabla genérica ----------
function DataTable<T extends { id?: number }>({
  fields,
  rows,
  empty,
  getValue,
  renderAmount,
  amountClass,
  rowClass,
  leading,
  onRowClick,
  footerLabel,
  footerValue,
}: {
  fields: FieldDef[];
  rows: T[];
  empty: string;
  getValue: (row: T, field: FieldDef) => unknown;
  renderAmount: (row: T) => string;
  amountClass?: (row: T) => string;
  rowClass?: (row: T) => string;
  leading?: (row: T) => ReactNode;
  onRowClick: (row: T) => void;
  footerLabel: string;
  footerValue: string;
}) {
  const amountIndex = fields.findIndex((f) => f.builtin && f.key === 'amount');
  const cols = fields.length + (leading ? 1 : 0);
  return (
    <section className="card table-card">
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              {leading && <th className="lead" aria-label="Comprado" />}
              {fields.map((f) => (
                <th key={f.key} className={f.key === 'amount' || f.type === 'number' ? 'num' : ''}>
                  {f.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={cols} className="muted center pad">
                  {empty}
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr
                  key={row.id}
                  style={stagger(index)}
                  className={rowClass?.(row)}
                  tabIndex={0}
                  onClick={() => onRowClick(row)}
                  onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && onRowClick(row)}
                >
                  {leading && <td className="lead">{leading(row)}</td>}
                  {fields.map((f) =>
                    f.builtin && f.key === 'amount' ? (
                      <td key={f.key} className={`num amount ${amountClass?.(row) ?? ''}`}>
                        {renderAmount(row)}
                      </td>
                    ) : (
                      <td key={f.key} className={f.type === 'number' ? 'num' : f.type === 'date' ? 'nowrap' : ''}>
                        {displayValue(f, getValue(row, f))}
                      </td>
                    ),
                  )}
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr>
              {leading && <td className="lead" />}
              {fields.map((f, i) => (
                <td key={f.key} className={i === amountIndex ? 'num' : ''}>
                  {i === amountIndex ? footerValue : i === 0 ? footerLabel : ''}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      {rows.length > 0 && <p className="small muted table-hint">Toca una fila para editarla o eliminarla</p>}
    </section>
  );
}

// ---------- Modales de edición ----------
function extraToStrings(extra: Record<string, string | number>): Record<string, string> {
  return Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v)]));
}

function MovementModal({
  goalId,
  editor,
  fields,
  locations,
  onClose,
  onSaved,
  onDelete,
}: {
  goalId: number;
  editor: MovementEditor;
  fields: FieldDef[];
  locations: string[];
  onClose: () => void;
  onSaved: (type: MovementType, amount: number, location: string, date: string) => void;
  onDelete: (m: Movement) => Promise<void>;
}) {
  const initial = editor.mode === 'edit' ? editor.movement : null;
  const k = `movform:${goalId}:${initial?.id ?? 'new'}:`;
  const close = () => {
    clearDrafts(k);
    onClose();
  };
  const [type, setType] = usePersistentState<MovementType>(k + 'type', initial?.type ?? (editor.mode === 'new' ? editor.type : 'deposit'));
  const [values, setValues] = usePersistentState<Record<string, string>>(k + 'values', () =>
    initial
      ? {
          ...extraToStrings(initial.extra),
          concept: initial.concept,
          amount: groupDigits(String(initial.amount)),
          location: initial.location,
          date: initial.date,
        }
      : { date: todayISO() },
  );
  const [deleteError, setDeleteError] = useState('');

  const submit = async () => {
    const input = {
      type,
      concept: values.concept ?? '',
      amount: parseAmount(values.amount ?? ''),
      location: values.location ?? '',
      date: values.date ?? '',
      extra: values,
    };
    if (initial) await updateMovement(initial.id!, input);
    else {
      await addMovement(goalId, input);
      onSaved(type, input.amount, input.location, input.date || todayISO());
    }
    close();
  };

  const title = initial ? 'Editar movimiento' : type === 'deposit' ? 'Ingresar ahorro' : 'Retirar ahorro';

  return (
    <Modal title={title} onClose={close}>
      <div
        className="segmented sliding"
        role="radiogroup"
        aria-label="Tipo de movimiento"
        data-tone={type === 'deposit' ? 'in' : 'out'}
        style={{ '--n': 2, '--idx': type === 'deposit' ? 0 : 1 } as CSSProperties}
      >
        <button type="button" role="radio" aria-checked={type === 'deposit'} className={type === 'deposit' ? 'on-in' : ''} onClick={() => setType('deposit')}>
          + Ingreso
        </button>
        <button type="button" role="radio" aria-checked={type === 'withdrawal'} className={type === 'withdrawal' ? 'on-out' : ''} onClick={() => setType('withdrawal')}>
          − Retiro
        </button>
      </div>
      <Form
        submitLabel={initial ? 'Guardar cambios' : type === 'deposit' ? 'Ingresar' : 'Retirar'}
        submitTone={type === 'deposit' ? 'success' : 'danger'}
        onSubmit={submit}
        extraActions={
          initial && (
            <button
              type="button"
              className="btn btn-ghost danger"
              onClick={async () => {
                try {
                  await onDelete(initial);
                  close();
                } catch (err) {
                  setDeleteError(errorMessage(err));
                }
              }}
            >
              <Icon name="trash" size={18} /> Eliminar
            </button>
          )
        }
      >
        <RecordFields fields={fields} values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} suggestions={{ location: locations }} />
        {deleteError && (
          <p className="form-error" role="alert">
            {deleteError}
          </p>
        )}
      </Form>
    </Modal>
  );
}

function BudgetModal({
  goalId,
  editor,
  fields,
  onClose,
  onDelete,
}: {
  goalId: number;
  editor: BudgetEditor;
  fields: FieldDef[];
  onClose: () => void;
  onDelete: (i: BudgetItem) => Promise<void>;
}) {
  const initial = editor.mode === 'edit' ? editor.item : null;
  const k = `budgetform:${goalId}:${initial?.id ?? 'new'}:`;
  const close = () => {
    clearDrafts(k);
    onClose();
  };
  const [values, setValues] = usePersistentState<Record<string, string>>(k + 'values', () =>
    initial ? { ...extraToStrings(initial.extra), name: initial.name, amount: groupDigits(String(initial.amount)) } : {},
  );

  return (
    <Modal title={initial ? 'Editar artículo' : 'Añadir artículo'} onClose={close}>
      <Form
        submitLabel={initial ? 'Guardar cambios' : 'Añadir'}
        onSubmit={async () => {
          const input = { name: values.name ?? '', amount: parseAmount(values.amount ?? ''), extra: values };
          if (initial) await updateBudgetItem(initial.id!, input);
          else await addBudgetItem(goalId, input);
          close();
        }}
        extraActions={
          initial && (
            <button
              type="button"
              className="btn btn-ghost danger"
              onClick={async () => {
                await onDelete(initial);
                close();
              }}
            >
              <Icon name="trash" size={18} /> Eliminar
            </button>
          )
        }
      >
        <RecordFields fields={fields} values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} />
      </Form>
    </Modal>
  );
}
