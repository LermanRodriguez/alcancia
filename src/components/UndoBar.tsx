import { useState } from 'react';
import { dismissUndo, UNDO_DURATION_MS, useUndo } from '../lib/undo';
import { errorMessage } from '../lib/validation';
import { playAction } from '../lib/sounds';

/** Barra flotante "Eliminado · Deshacer" con cuenta regresiva. */
export function UndoBar() {
  const entry = useUndo();
  const [error, setError] = useState('');
  if (!entry && !error) return null;

  if (error) {
    return (
      <div className="undo-bar" role="alert" onClick={() => setError('')}>
        <span>{error}</span>
      </div>
    );
  }

  return (
    <div className="undo-bar" role="status" key={entry!.id}>
      <span>{entry!.label}</span>
      <button
        type="button"
        onClick={async () => {
          const undo = entry!.undo;
          dismissUndo();
          try {
            await undo();
            playAction('undo');
          } catch (err) {
            setError(errorMessage(err));
            window.setTimeout(() => setError(''), 3500);
          }
        }}
      >
        Deshacer
      </button>
      <span className="undo-timer" style={{ animationDuration: `${UNDO_DURATION_MS}ms` }} />
    </div>
  );
}
