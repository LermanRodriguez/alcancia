import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { exportExcel } from '../lib/backup';
import { markBackupDone, reminderState, snoozeReminder, type ReminderState } from '../lib/backupReminder';
import { stampedName } from '../lib/files';
import { useFileExport } from './ExportResult';
import { errorMessage } from '../lib/validation';
import { ConfirmIdentity } from './ConfirmIdentity';
import { useChallengeChoice } from './ChallengeChoice';
import { Icon } from './Icon';

/** Tarjeta en el inicio que recuerda hacer respaldo en Excel. */
export function BackupReminder({ onToast }: { onToast: (msg: string) => void }) {
  const { user } = useAuth();
  const [state, setState] = useState<ReminderState | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const files = useFileExport();
  const choice = useChallengeChoice();

  useEffect(() => {
    if (user) void reminderState(user.id).then(setState);
  }, [user]);

  if (!state?.due) return files.node;

  const backup = async () => {
    const includeChallenges = await choice.ask('excel');
    if (includeChallenges === null) return;
    setBusy(true);
    try {
      const saved = await files.exportFile(stampedName('alcancia-respaldo', 'xlsx'), await exportExcel({ includeChallenges }), 'Respaldo de Alcancía');
      if (saved.saved) {
        await markBackupDone();
        setState(null);
      }
    } catch (e) {
      if (!String((e as Error)?.message).toLowerCase().includes('cancel')) onToast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="backup-reminder card stagger" role="status">
        <span className="backup-reminder-icon" aria-hidden="true">
          <Icon name="database" size={22} />
        </span>
        <div className="backup-reminder-text">
          <strong>{state.never ? 'Protege tus ahorros' : `Hace ${state.days} días no haces respaldo`}</strong>
          <span className="small muted">
            {state.never
              ? 'Aún no has hecho un respaldo. Si pierdes el teléfono, perderías tus datos.'
              : 'Exporta tu Excel para no perder nada si cambias o pierdes el teléfono.'}
          </span>
          <div className="backup-reminder-actions">
            <button className="btn btn-primary" disabled={busy} onClick={() => setConfirm(true)}>
              <Icon name="download" size={16} /> {busy ? 'Generando…' : 'Respaldar ahora'}
            </button>
            <button
              className="btn btn-ghost"
              onClick={async () => {
                await snoozeReminder(3);
                setState(null);
              }}
            >
              Luego
            </button>
          </div>
        </div>
      </section>
      {files.node}
      {choice.node}
      {confirm && <ConfirmIdentity reason="Para exportar tu respaldo en Excel" onConfirmed={() => void backup()} onClose={() => setConfirm(false)} />}
    </>
  );
}
