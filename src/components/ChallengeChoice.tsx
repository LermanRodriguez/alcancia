import { useRef, useState } from 'react';
import { db } from '../db/db';
import { Icon } from './Icon';
import { Modal } from './ui';

type Kind = 'excel' | 'pdf';

/**
 * Antes de exportar pregunta si se incluyen los retos:
 *  - Con retos  → respaldo completo: al restaurar, los retos vuelven con su progreso.
 *  - Sin retos  → solo un documento con la información (al restaurar desde él, no hay retos).
 * Si no hay retos creados, no pregunta nada.
 */
export function useChallengeChoice() {
  const [asking, setAsking] = useState<Kind | null>(null);
  const resolver = useRef<((v: boolean | null) => void) | null>(null);

  const finish = (v: boolean | null) => {
    resolver.current?.(v);
    resolver.current = null;
    setAsking(null);
  };

  const ask = async (kind: Kind): Promise<boolean | null> => {
    if ((await db.challenges.count()) === 0) return true;
    return new Promise((resolve) => {
      resolver.current = resolve;
      setAsking(kind);
    });
  };

  const node = asking && (
    <Modal title="¿Incluir tus retos?" onClose={() => finish(null)}>
      <p className="small muted">Tienes retos de ahorro. Elige cómo quieres {asking === 'excel' ? 'el Excel' : 'el PDF'}:</p>
      <div className="choice-list">
        <button type="button" className="choice-card" onClick={() => finish(true)}>
          <span className="choice-emoji" aria-hidden="true">
            🎮
          </span>
          <span>
            <strong>Con retos</strong>
            <small className="muted">
              {asking === 'excel'
                ? 'Respaldo completo: si lo restauras, tus retos vuelven tal cual, con las semanas y rachas que llevas.'
                : 'Incluye una página con el progreso de tus retos.'}
            </small>
          </span>
          <Icon name="next" size={16} />
        </button>
        <button type="button" className="choice-card" onClick={() => finish(false)}>
          <span className="choice-emoji" aria-hidden="true">
            📄
          </span>
          <span>
            <strong>Sin retos</strong>
            <small className="muted">
              {asking === 'excel'
                ? 'Solo un documento con tu información. Si restauras desde este archivo, no tendrás retos.'
                : 'Solo tus metas y movimientos.'}
            </small>
          </span>
          <Icon name="next" size={16} />
        </button>
      </div>
    </Modal>
  );

  return { ask, node };
}
