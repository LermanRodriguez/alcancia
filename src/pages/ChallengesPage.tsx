import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type CSSProperties } from 'react';
import {
  CHALLENGE_INFO,
  checkWeek,
  computeStreak,
  createChallenge,
  deleteChallenge,
  doneWeeks,
  listChallenges,
  ROUNDUP_STEPS,
  roundupTotal,
  streakDeposit,
  uncheckWeek,
  weekAmount,
  weeksTotal,
  WEEKS,
  type ChallengeView,
} from '../db/challenges';
import type { ChallengeKind, Goal, Movement } from '../db/types';
import { visibleData } from '../db/visible';
import { Icon } from '../components/Icon';
import { Confetti, stagger } from '../components/motion';
import { ComboInput } from '../components/RecordFields';
import { ConfirmDialog, Form, Modal, parseAmount, ProgressBar, useToast } from '../components/ui';
import { groupDigits, money, percent } from '../lib/format';
import { playAction } from '../lib/sounds';
import { errorMessage, ValidationError } from '../lib/validation';

/** Ubicaciones usadas en la meta, de la más reciente a la más vieja. */
function goalLocations(movements: Movement[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of [...movements].sort((a, b) => b.createdAt - a.createdAt)) {
    const key = m.location.trim().toLowerCase();
    if (m.location.trim() && !seen.has(key)) {
      seen.add(key);
      out.push(m.location.trim());
    }
  }
  return out;
}

export function ChallengesPage({ onBack, onOpenGoal }: { onBack: () => void; onOpenGoal: (id: number) => void }) {
  const list = useLiveQuery(() => listChallenges(), []);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const toast = useToast();
  const open = list?.find((v) => v.challenge.id === openId) ?? null;

  const party = () => {
    setCelebrate(true);
    playAction('complete');
    window.setTimeout(() => setCelebrate(false), 3600);
  };

  return (
    <div className="page">
      <header className="topbar">
        <button className="icon-btn" onClick={onBack} aria-label="Volver">
          <Icon name="back" />
        </button>
        <h2 className="topbar-title">Retos</h2>
        <span className="icon-btn-spacer" />
      </header>

      <section className="hero">
        <p className="muted">Juega y ahorra 🎮</p>
        <h1>Tus retos</h1>
      </section>

      {list && list.length === 0 && (
        <div className="empty stagger">
          <span className="challenge-empty-emoji" aria-hidden="true">
            🎯
          </span>
          <h3>Aún no tienes retos</h3>
          <p className="muted">Escoge un juego, átalo a una de tus metas y lo que ahorres en el reto entra directo a esa meta.</p>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            Crear reto
          </button>
        </div>
      )}

      <ul className="challenge-list">
        {list?.map((v, index) => (
          <li key={v.challenge.id} className="stagger" style={stagger(index)}>
            <ChallengeCard view={v} onOpen={() => setOpenId(v.challenge.id!)} />
          </li>
        ))}
      </ul>

      {list && list.length > 0 && (
        <button className="fab" onClick={() => setCreating(true)} aria-label="Nuevo reto">
          <Icon name="plus" size={24} />
        </button>
      )}

      {creating && (
        <NewChallengeModal
          hasRoundup={!!list?.some((v) => v.challenge.kind === 'roundup' && v.challenge.status === 'active')}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            playAction('create');
            setCreating(false);
            setOpenId(id);
          }}
        />
      )}
      {open && (
        <ChallengeDetail
          view={open}
          onClose={() => setOpenId(null)}
          onToast={toast.show}
          onCompleted={party}
          onOpenGoal={() => onOpenGoal(open.goal.id!)}
        />
      )}
      {celebrate && (
        <>
          <Confetti />
          <div className="toast" role="status">
            ¡Reto completado! 🏆
          </div>
        </>
      )}
      {toast.node}
    </div>
  );
}

// ---------- Tarjeta del listado ----------
function ChallengeCard({ view, onOpen }: { view: ChallengeView; onOpen: () => void }) {
  const { challenge: c, goal, movements } = view;
  const info = CHALLENGE_INFO[c.kind];
  let line: string;
  let pct: number | null = null;
  if (c.kind === 'weeks52') {
    const done = doneWeeks(c, movements);
    const saved = done.reduce((s, w) => s + weekAmount(c, w), 0);
    pct = percent(saved, weeksTotal(c));
    line = `${done.length}/${WEEKS} semanas · ${money(saved)} de ${money(weeksTotal(c))}`;
  } else if (c.kind === 'streak') {
    const s = computeStreak(c, movements);
    line = `🔥 ${s.current} ${s.current === 1 ? 'día' : 'días'} seguidos · récord ${s.best}${s.todayDone ? ' · hoy ✅' : ''}`;
  } else {
    const r = roundupTotal(c, movements);
    line = `${money(r.amount)} redondeados en ${r.count} ${r.count === 1 ? 'ingreso' : 'ingresos'} · a ${money(c.base)}`;
  }
  return (
    <button className={`challenge-card ${c.status === 'done' ? 'is-done' : ''}`} style={{ '--goal': goal.color } as CSSProperties} onClick={onOpen}>
      <span className="challenge-emoji" aria-hidden="true">
        {info.emoji}
      </span>
      <span className="challenge-body">
        <strong>
          {info.title}
          {c.status === 'done' && <span className="chip chip-success">Completado 🏆</span>}
        </strong>
        <span className="small muted">
          {goal.emoji} {goal.name}
        </span>
        <span className="small">{line}</span>
        {pct !== null && <ProgressBar value={pct} />}
      </span>
      <Icon name="next" size={16} />
    </button>
  );
}

// ---------- Crear reto ----------
function NewChallengeModal({ hasRoundup, onClose, onCreated }: { hasRoundup: boolean; onClose: () => void; onCreated: (id: number) => void }) {
  const goals = useLiveQuery(async () => (await visibleData()).goals.filter((g) => !g.archived), []);
  const [kind, setKind] = useState<ChallengeKind | null>(null);
  const [goalId, setGoalId] = useState<number | null>(null);
  const [base, setBase] = useState('');
  const defaults: Record<ChallengeKind, string> = { weeks52: '1.000', streak: '0', roundup: '1.000' };

  return (
    <Modal title="Nuevo reto" onClose={onClose}>
      <Form
        submitLabel="Empezar reto"
        onSubmit={async () => {
          if (!kind) throw new ValidationError('Elige un juego');
          if (!goalId) throw new ValidationError('Elige la meta del reto');
          const value = kind === 'streak' && !base.trim() ? 0 : parseAmountOrZero(base || defaults[kind]);
          onCreated(await createChallenge({ kind, goalId, base: value }));
        }}
      >
        <div className="field">
          <span className="field-label">Juego</span>
          <div className="challenge-kinds" role="radiogroup" aria-label="Tipo de reto">
            {(Object.keys(CHALLENGE_INFO) as ChallengeKind[]).map((k) => {
              const info = CHALLENGE_INFO[k];
              const disabled = k === 'roundup' && hasRoundup;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  disabled={disabled}
                  className={`challenge-kind ${kind === k ? 'selected' : ''}`}
                  onClick={() => {
                    setKind(k);
                    setBase(defaults[k]);
                  }}
                >
                  <span className="challenge-emoji" aria-hidden="true">
                    {info.emoji}
                  </span>
                  <span>
                    <strong>{info.title}</strong>
                    <small className="muted">{disabled ? 'Ya tienes uno activo' : info.description}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {kind && (
          <>
            <div className="field">
              <span className="field-label">¿A qué meta va lo que ahorres?</span>
              {goals && goals.length === 0 ? (
                <p className="small muted">Primero crea una meta.</p>
              ) : (
                <GoalPicker goals={goals ?? []} value={goalId} onChange={setGoalId} />
              )}
            </div>

            {kind === 'weeks52' && (
              <div className="field">
                <label className="field-label" htmlFor="ch-base">
                  Monto de la semana 1
                </label>
                <input id="ch-base" inputMode="numeric" autoComplete="off" value={base} maxLength={9} onChange={(e) => setBase(groupDigits(e.target.value.replace(/\D/g, '')))} />
                <small className="hint">
                  Al final del reto habrás ahorrado <strong>{money(parseAmountOrZero(base) * 1378)}</strong> (la semana 52 son {money(parseAmountOrZero(base) * 52)}).
                </small>
              </div>
            )}
            {kind === 'streak' && (
              <div className="field">
                <label className="field-label" htmlFor="ch-base">
                  Mínimo por día (0 = cualquier monto)
                </label>
                <input id="ch-base" inputMode="numeric" autoComplete="off" value={base} maxLength={11} onChange={(e) => setBase(groupDigits(e.target.value.replace(/\D/g, '')))} />
                <small className="hint">Cualquier ingreso del día en la meta cuenta para la racha, también los que hagas desde la meta.</small>
              </div>
            )}
            {kind === 'roundup' && (
              <div className="field">
                <span className="field-label">Redondear a múltiplos de</span>
                <div className="chip-options" role="radiogroup" aria-label="Redondear a">
                  {ROUNDUP_STEPS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={parseAmountOrZero(base) === s}
                      className={`chip-option ${parseAmountOrZero(base) === s ? 'selected' : ''}`}
                      onClick={() => setBase(groupDigits(String(s)))}
                    >
                      {money(s)}
                    </button>
                  ))}
                </div>
                <small className="hint">Ej: ingresas {money(18_700)} → te proponemos {money(Math.ceil(18_700 / (parseAmountOrZero(base) || 1000)) * (parseAmountOrZero(base) || 1000))}.</small>
              </div>
            )}
          </>
        )}
      </Form>
    </Modal>
  );
}

function parseAmountOrZero(v: string): number {
  try {
    return v.trim() ? parseAmount(v) : 0;
  } catch {
    return 0;
  }
}

function GoalPicker({ goals, value, onChange }: { goals: Goal[]; value: number | null; onChange: (id: number) => void }) {
  return (
    <div className="transfer-targets" role="radiogroup" aria-label="Meta del reto">
      {goals.map((g) => (
        <button
          key={g.id}
          type="button"
          role="radio"
          aria-checked={value === g.id}
          className={`transfer-target ${value === g.id ? 'selected' : ''}`}
          style={{ '--goal': g.color } as CSSProperties}
          onClick={() => onChange(g.id!)}
        >
          <span className="goal-avatar">{g.emoji}</span>
          <span className="transfer-target-name">{g.name}</span>
          {value === g.id && <Icon name="check" size={16} />}
        </button>
      ))}
    </div>
  );
}

// ---------- Detalle ----------
function ChallengeDetail({
  view,
  onClose,
  onToast,
  onCompleted,
  onOpenGoal,
}: {
  view: ChallengeView;
  onClose: () => void;
  onToast: (m: string) => void;
  onCompleted: () => void;
  onOpenGoal: () => void;
}) {
  const { challenge: c, goal } = view;
  const info = CHALLENGE_INFO[c.kind];
  const [deleting, setDeleting] = useState(false);
  return (
    <Modal title={`${info.emoji} ${info.title}`} onClose={onClose}>
      <button type="button" className="challenge-goal-link" style={{ '--goal': goal.color } as CSSProperties} onClick={onOpenGoal}>
        <span className="goal-avatar">{goal.emoji}</span>
        <span>
          <small className="muted">Lo que ahorres va a</small>
          <strong>{goal.name}</strong>
        </span>
        <Icon name="next" size={16} />
      </button>

      {c.kind === 'weeks52' && <WeeksBoard view={view} onToast={onToast} onCompleted={onCompleted} />}
      {c.kind === 'streak' && <StreakBoard view={view} onToast={onToast} />}
      {c.kind === 'roundup' && <RoundupBoard view={view} />}

      <button type="button" className="btn btn-ghost danger block challenge-delete" onClick={() => setDeleting(true)}>
        <Icon name="trash" size={18} /> Eliminar reto
      </button>
      {deleting && (
        <ConfirmDialog
          title="Eliminar reto"
          message={<>El reto se elimina, pero lo que ya ahorraste se queda en {goal.name}.</>}
          onConfirm={async () => {
            await deleteChallenge(c.id!);
            playAction('delete');
            onToast('Reto eliminado');
            onClose();
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </Modal>
  );
}

function WeeksBoard({ view, onToast, onCompleted }: { view: ChallengeView; onToast: (m: string) => void; onCompleted: () => void }) {
  const { challenge: c, movements } = view;
  const done = new Set(doneWeeks(c, movements));
  const saved = [...done].reduce((s, w) => s + weekAmount(c, w), 0);
  const [checking, setChecking] = useState<number | null>(null);
  const [unchecking, setUnchecking] = useState<number | null>(null);
  const locations = goalLocations(movements);
  const [location, setLocation] = useState(locations[0] ?? '');

  return (
    <>
      <div className="challenge-stats">
        <div>
          <span className="label">Semanas</span>
          <strong>
            {done.size}/{WEEKS}
          </strong>
        </div>
        <div>
          <span className="label">Ahorrado</span>
          <strong className="text-success">{money(saved)}</strong>
        </div>
        <div>
          <span className="label">Meta del reto</span>
          <strong>{money(weeksTotal(c))}</strong>
        </div>
      </div>
      <ProgressBar value={percent(saved, weeksTotal(c))} />
      <p className="small muted">Toca una semana para ahorrarla. Puedes hacerlas en cualquier orden.</p>
      <div className="weeks-grid" role="list">
        {Array.from({ length: WEEKS }, (_, i) => i + 1).map((w) => (
          <button
            key={w}
            type="button"
            role="listitem"
            className={`week-cell ${done.has(w) ? 'done' : ''}`}
            aria-label={`Semana ${w}: ${money(weekAmount(c, w))}${done.has(w) ? ', cumplida' : ''}`}
            onClick={() => (done.has(w) ? setUnchecking(w) : setChecking(w))}
          >
            <span className="week-n">{done.has(w) ? '✓' : w}</span>
            <span className="week-amount">{shortMoney(weekAmount(c, w))}</span>
          </button>
        ))}
      </div>

      {checking !== null && (
        <Modal title={`Semana ${checking}`} onClose={() => setChecking(null)}>
          <Form
            submitLabel={`Ahorrar ${money(weekAmount(c, checking))}`}
            submitTone="success"
            onSubmit={async () => {
              const { completed } = await checkWeek(c.id!, checking, location);
              playAction('deposit');
              setChecking(null);
              if (completed) onCompleted();
              else onToast(`Semana ${checking} cumplida 💪`);
            }}
          >
            <p className="center challenge-amount text-success">+{money(weekAmount(c, checking))}</p>
            <div className="field">
              <label className="field-label" htmlFor="week-location">
                ¿Dónde lo guardas?
              </label>
              <ComboInput id="week-location" value={location} onChange={setLocation} options={locations} maxLength={60} placeholder="Nequi, efectivo, alcancía" />
            </div>
          </Form>
        </Modal>
      )}
      {unchecking !== null && (
        <ConfirmDialog
          title={`Desmarcar semana ${unchecking}`}
          message={<>Se eliminará el ingreso de {money(weekAmount(c, unchecking))} que registró esta semana en la meta.</>}
          confirmLabel="Desmarcar"
          onConfirm={async () => {
            try {
              await uncheckWeek(c.id!, unchecking);
              playAction('uncheck');
            } catch (err) {
              onToast(errorMessage(err));
            }
          }}
          onClose={() => setUnchecking(null)}
        />
      )}
    </>
  );
}

/** $1.000 → "1k", $25.000 → "25k", $1.500.000 → "1,5M" (para que quepa en la casilla). */
function shortMoney(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString('es-CO', { maximumFractionDigits: 1 })}M`;
  if (n >= 1_000) return `${(n / 1_000).toLocaleString('es-CO', { maximumFractionDigits: 1 })}k`;
  return String(n);
}

const WEEKDAY = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

function StreakBoard({ view, onToast }: { view: ChallengeView; onToast: (m: string) => void }) {
  const { challenge: c, movements } = view;
  const s = computeStreak(c, movements);
  const locations = goalLocations(movements);
  const [saving, setSaving] = useState(false);
  const [amount, setAmount] = useState(c.base ? groupDigits(String(c.base)) : '');
  const [location, setLocation] = useState(locations[0] ?? '');

  return (
    <>
      <div className="streak-hero">
        <span className={`streak-flame ${s.current > 0 ? 'lit' : ''}`} aria-hidden="true">
          🔥
        </span>
        <strong className="streak-count">{s.current}</strong>
        <span className="muted">{s.current === 1 ? 'día seguido' : 'días seguidos'}</span>
      </div>
      <div className="challenge-stats">
        <div>
          <span className="label">Récord</span>
          <strong>{s.best}</strong>
        </div>
        <div>
          <span className="label">Salvavidas</span>
          <strong>{s.freezes ? '🛟'.repeat(s.freezes) : '—'}</strong>
        </div>
        <div>
          <span className="label">Mínimo</span>
          <strong>{c.base ? money(c.base) : 'Libre'}</strong>
        </div>
      </div>
      <div className="streak-days" aria-label="Últimos 14 días">
        {s.days.map((d) => (
          <span key={d.date} className={`streak-day ${d.state}`} title={d.date}>
            <small>{WEEKDAY[new Date(d.date + 'T12:00:00Z').getUTCDay()]}</small>
            <span>{d.state === 'done' ? '🔥' : d.state === 'frozen' ? '🛟' : d.state === 'miss' ? '·' : ''}</span>
          </span>
        ))}
      </div>
      {s.todayDone ? (
        <p className="center small text-success">¡Hoy ya ahorraste! Vuelve mañana para seguir la racha. 💪</p>
      ) : saving ? (
        <Form
          submitLabel="Ahorrar hoy"
          submitTone="success"
          onSubmit={async () => {
            await streakDeposit(c.id!, parseAmount(amount), location);
            playAction('deposit');
            setSaving(false);
            onToast(`🔥 ¡Racha de ${s.current + 1} ${s.current + 1 === 1 ? 'día' : 'días'}!`);
          }}
        >
          <div className="field">
            <label className="field-label" htmlFor="streak-amount">
              Valor
            </label>
            <input id="streak-amount" inputMode="numeric" autoComplete="off" value={amount} maxLength={17} placeholder="0" onChange={(e) => setAmount(groupDigits(e.target.value.replace(/\D/g, '')))} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="streak-location">
              ¿Dónde lo guardas?
            </label>
            <ComboInput id="streak-location" value={location} onChange={setLocation} options={locations} maxLength={60} placeholder="Nequi, efectivo, alcancía" />
          </div>
        </Form>
      ) : (
        <button type="button" className="btn btn-success block" onClick={() => setSaving(true)}>
          <Icon name="plus" size={18} /> Ahorrar hoy
        </button>
      )}
      <p className="small muted">Cada 7 días seguidos ganas un salvavidas 🛟 (máximo 2): si un día no ahorras, se usa solo y no pierdes la racha.</p>
    </>
  );
}

function RoundupBoard({ view }: { view: ChallengeView }) {
  const { challenge: c, movements } = view;
  const r = roundupTotal(c, movements);
  const recent = movements.filter((m) => m.challengeId === c.id).sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);
  return (
    <>
      <div className="challenge-stats">
        <div>
          <span className="label">Redondeado</span>
          <strong className="text-success">{money(r.amount)}</strong>
        </div>
        <div>
          <span className="label">Veces</span>
          <strong>{r.count}</strong>
        </div>
        <div>
          <span className="label">Múltiplo</span>
          <strong>{money(c.base)}</strong>
        </div>
      </div>
      <p className="small muted">
        Cada vez que registres un ingreso en cualquier meta que no sea un monto redondo, te proponemos redondearlo. Tú decides si lo aceptas.
      </p>
      {recent.length > 0 && (
        <ul className="roundup-recent">
          {recent.map((m) => (
            <li key={m.id}>
              <span>{m.concept.replace(/^🪙\s*/, '')}</span>
              <strong className="text-success">+{money(m.amount)}</strong>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
