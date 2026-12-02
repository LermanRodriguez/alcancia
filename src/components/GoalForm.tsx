import { useState, type CSSProperties } from 'react';
import { createGoal, DEFAULT_COLOR, DEFAULT_EMOJI, updateGoal, updateGoalDeadline } from '../db/repo';
import type { Goal } from '../db/types';
import { clearDrafts, usePersistentState } from '../lib/draft';
import { playAction } from '../lib/sounds';
import { todayISO } from '../lib/format';
import { ValidationError } from '../lib/validation';
import { ConfirmIdentity } from './ConfirmIdentity';
import { DateWheel, longDate } from './DateWheel';
import { Icon } from './Icon';
import { capitalizeFirst, Field, Form, Modal, TEXT_INPUT_PROPS } from './ui';

const EMOJIS = [
  '🎯', '📱', '💻', '🎧', '🎮', '📷', '⌚', '🚗', '🏍️', '🚲', '✈️', '🏖️',
  '🏠', '🛋️', '👟', '👕', '🎒', '💍', '🎓', '📚', '🎸', '⚽', '🏋️', '🐶',
  '🎁', '🎄', '🎂', '💊', '🛠️', '💼', '🌎', '⛰️', '🍔', '☕', '💰', '🐷',
];
const COLORS = ['#1f8a5b', '#0ea5e9', '#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#eab308', '#14b8a6', '#64748b', '#a16207', '#0f172a'];

function addDaysISO(days: number) {
  const d = new Date(todayISO() + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Modal para crear o editar una meta: nombre, descripción, emoji, color y fecha límite opcional. */
export function GoalFormModal({ goal, onClose, onSaved }: { goal?: Goal; onClose: () => void; onSaved?: (id: number) => void }) {
  const editing = !!goal;
  const k = `goalform:${goal?.id ?? 'new'}:`;
  const [name, setName] = usePersistentState(k + 'name', goal?.name ?? '');
  const [description, setDescription] = usePersistentState(k + 'description', goal?.description ?? '');
  const [emoji, setEmoji] = usePersistentState(k + 'emoji', goal?.emoji ?? DEFAULT_EMOJI);
  const [customEmoji, setCustomEmoji] = usePersistentState(k + 'customEmoji', '');
  const [color, setColor] = usePersistentState(k + 'color', goal?.color ?? DEFAULT_COLOR);
  const [hasDeadline, setHasDeadline] = usePersistentState(k + 'hasDeadline', !!goal?.deadline);
  const [projection, setProjection] = usePersistentState(k + 'projection', !!goal?.projection);
  const [deadline, setDeadline] = usePersistentState(k + 'deadline', goal?.deadline || addDaysISO(30));
  // En edición, la fecha límite está bloqueada hasta confirmar identidad (esto no se guarda como borrador).
  const [deadlineUnlocked, setDeadlineUnlocked] = useState(!editing);
  const [askIdentity, setAskIdentity] = useState(false);

  const close = () => {
    clearDrafts(k);
    onClose();
  };
  const finalDeadline = hasDeadline ? deadline : '';
  const minDeadline = addDaysISO(1);
  const maxDeadline = `${new Date().getFullYear() + 20}-12-31`;

  return (
    <>
      <Modal title={editing ? 'Editar meta' : 'Nueva meta'} onClose={close}>
        <Form
          submitLabel={editing ? 'Guardar cambios' : 'Crear meta'}
          onSubmit={async () => {
            if (hasDeadline && !deadline) throw new ValidationError('Elige la fecha límite');
            if (editing) {
              await updateGoal(goal.id!, { name, description, emoji, color, projection });
              if (deadlineUnlocked && finalDeadline !== goal.deadline) await updateGoalDeadline(goal.id!, finalDeadline);
              close();
            } else {
              const id = await createGoal({ name, description, emoji, color, deadline: finalDeadline, projection });
              playAction('create');
              close();
              onSaved?.(id);
            }
          }}
        >
          <div className="goal-preview" style={{ '--goal': color } as CSSProperties}>
            <span className="goal-avatar lg" key={emoji}>
              {emoji}
            </span>
            <strong>{name.trim() || 'Tu meta'}</strong>
          </div>

          <Field label="Nombre de la meta">
            {(id) => <input id={id} {...TEXT_INPUT_PROPS} value={name} maxLength={60} placeholder="Ej: Teléfono nuevo" onChange={(e) => setName(capitalizeFirst(e.target.value))} />}
          </Field>
          <Field label="Descripción (opcional)">
            {(id) => (
              <textarea
                id={id}
                {...TEXT_INPUT_PROPS}
                rows={2}
                value={description}
                maxLength={200}
                placeholder="¿Para qué estás ahorrando?"
                onChange={(e) => setDescription(capitalizeFirst(e.target.value))}
              />
            )}
          </Field>

          <div className="field">
            <span className="field-label">Emoji</span>
            <div className="emoji-grid" role="radiogroup" aria-label="Emoji de la meta">
              {EMOJIS.map((e) => (
                <button key={e} type="button" role="radio" aria-checked={emoji === e} className={emoji === e ? 'selected' : ''} onClick={() => setEmoji(e)}>
                  {e}
                </button>
              ))}
            </div>
            <div className="custom-emoji">
              <input
                aria-label="Emoji personalizado"
                value={customEmoji}
                maxLength={16}
                autoComplete="off"
                placeholder="Pega o escribe cualquier emoji"
                onChange={(e) => {
                  setCustomEmoji(e.target.value);
                  if (e.target.value.trim()) setEmoji(e.target.value.trim());
                }}
              />
            </div>
          </div>

          <div className="field">
            <span className="field-label">Color</span>
            <div className="color-grid" role="radiogroup" aria-label="Color de la meta">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={`Color ${c}`}
                  className={color === c ? 'selected' : ''}
                  style={{ background: c }}
                  onClick={() => setColor(c)}
                >
                  {color === c && <Icon name="check" size={16} />}
                </button>
              ))}
              <label className={`color-custom ${!COLORS.includes(color) ? 'selected' : ''}`} title="Color personalizado">
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Color personalizado" />
                <span style={{ background: COLORS.includes(color) ? undefined : color }}>+</span>
              </label>
            </div>
          </div>

          <div className="field">
            <label className="switch-row">
              <span>
                <Icon name="calendar" size={18} /> Fecha límite
                {editing && !deadlineUnlocked && <Icon name="lock" size={14} />}
              </span>
              <input type="checkbox" className="switch" checked={hasDeadline} disabled={!deadlineUnlocked} onChange={(e) => setHasDeadline(e.target.checked)} />
            </label>
            {hasDeadline && deadlineUnlocked && (
              <DateWheel value={deadline < minDeadline ? minDeadline : deadline} onChange={setDeadline} min={minDeadline} max={maxDeadline} />
            )}
            {hasDeadline && !deadlineUnlocked && goal?.deadline && (
              <p className="deadline-locked">
                <Icon name="lock" size={16} /> {longDate(goal.deadline)}
              </p>
            )}
            {editing && !deadlineUnlocked && (
              <button type="button" className="link-btn left" onClick={() => setAskIdentity(true)}>
                <Icon name="lock" size={14} /> {goal.deadline ? 'Cambiar fecha límite' : 'Agregar fecha límite'}
              </button>
            )}
            {!editing && <small className="hint">Opcional. Te diremos cuánto ahorrar por día y por semana para llegar a tiempo.</small>}
          </div>

          <div className="field">
            <label className="switch-row">
              <span>
                <Icon name="chart" size={18} /> Proyección
              </span>
              <input type="checkbox" className="switch" checked={projection} onChange={(e) => setProjection(e.target.checked)} />
            </label>
            <small className="hint">Calcula en qué fecha completarías la meta al ritmo que vas ahorrando.</small>
          </div>
        </Form>
      </Modal>
      {askIdentity && (
        <ConfirmIdentity reason="Para cambiar la fecha límite de la meta" onConfirmed={() => setDeadlineUnlocked(true)} onClose={() => setAskIdentity(false)} />
      )}
    </>
  );
}
