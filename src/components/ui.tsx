import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { pushBackHandler } from '../lib/back';
import { groupDigits, parseAmount } from '../lib/format';
import { errorMessage } from '../lib/validation';
import { playAction } from '../lib/sounds';
import { Icon } from './Icon';

// ---------- Modal (hoja inferior en móvil) ----------
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  useEffect(() => {
    const removeBack = pushBackHandler(onClose);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      removeBack();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // Se monta en <body> para que ninguna animación/transform de un padre lo encierre.
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ---------- Formulario con manejo de errores y envío ----------
export function Form({
  onSubmit,
  submitLabel,
  submitTone = 'primary',
  children,
  extraActions,
}: {
  onSubmit: () => Promise<void> | void;
  submitLabel: string;
  submitTone?: 'primary' | 'danger' | 'success';
  children: ReactNode;
  extraActions?: ReactNode;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handle(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit();
    } catch (err) {
      setError(errorMessage(err));
      playAction('error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={handle} noValidate>
      {children}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        {extraActions}
        <button type="submit" className={`btn btn-${submitTone}`} disabled={busy}>
          {busy ? 'Procesando…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <small className="hint">{hint}</small>}
    </div>
  );
}

/** Props para campos de texto libre: mayúscula inicial y autocorrector del teclado del teléfono. */
export const TEXT_INPUT_PROPS = {
  autoCapitalize: 'sentences',
  autoCorrect: 'on',
  spellCheck: true,
  inputMode: 'text',
} as const;

/** Pone en mayúscula la primera letra del texto (aunque el teclado no lo haga). */
export function capitalizeFirst(value: string): string {
  const i = value.search(/\S/);
  if (i < 0) return value;
  const ch = value[i];
  const up = ch.toLocaleUpperCase('es');
  return up === ch ? value : value.slice(0, i) + up + value.slice(i + 1);
}

// ---------- Input de dinero con separador de miles ----------
export function MoneyInput({ id, value, onChange, autoFocus }: { id: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <div className="money-input">
      <span>$</span>
      <input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        placeholder="0"
        maxLength={17}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(groupDigits(e.target.value))}
      />
    </div>
  );
}
export { parseAmount };

// ---------- Contraseña con botón de mostrar ----------
export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: 'current-password' | 'new-password';
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="password-input">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        maxLength={128}
        autoComplete={autoComplete}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
      <button type="button" className="icon-btn" onClick={() => setShow((s) => !s)} aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
        <Icon name={show ? 'eyeOff' : 'eye'} size={18} />
      </button>
    </div>
  );
}

// ---------- Confirmación ----------
export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Eliminar',
  tone = 'danger',
  onConfirm,
  onClose,
}: {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  tone?: 'danger' | 'success';
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <Form
        submitLabel={confirmLabel}
        submitTone={tone}
        onSubmit={async () => {
          await onConfirm();
          onClose();
        }}
        extraActions={
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
        }
      >
        <p className="muted">{message}</p>
      </Form>
    </Modal>
  );
}

export function ProgressBar({ value }: { value: number }) {
  return (
    <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <div className="progress-fill" style={{ width: `${value}%` }} />
    </div>
  );
}

/** Pequeño toast efímero para errores fuera de formularios. */
export function useToast() {
  const [msg, setMsg] = useState('');
  const timer = useRef<number>(0);
  const show = (m: string) => {
    setMsg(m);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(''), 3500);
  };
  const node = msg ? (
    <div className="toast" role="status">
      {msg}
    </div>
  ) : null;
  return { show, node };
}
