import { useState } from 'react';
import { saveToDevice, shareFile, type SaveResult } from '../lib/files';
import { playAction } from '../lib/sounds';
import { Icon } from './Icon';
import { Modal } from './ui';

interface Exported {
  name: string;
  blob: Blob;
  title: string;
  result: SaveResult;
}

/**
 * Exportar = guardar automáticamente en el teléfono (Documentos/Alcancia) y luego
 * ofrecer, de forma opcional, compartir el archivo.
 */
export function useFileExport() {
  const [exported, setExported] = useState<Exported | null>(null);

  const exportFile = async (name: string, blob: Blob, title: string): Promise<SaveResult> => {
    const result = await saveToDevice(name, blob);
    playAction(result.saved ? 'success' : 'error');
    setExported({ name, blob, title, result });
    return result;
  };

  const node = exported ? <ExportResultModal exported={exported} onChange={setExported} onClose={() => setExported(null)} /> : null;
  return { exportFile, node };
}

function ExportResultModal({ exported, onChange, onClose }: { exported: Exported; onChange: (e: Exported) => void; onClose: () => void }) {
  const [busy, setBusy] = useState<'share' | 'save' | null>(null);
  const [error, setError] = useState('');
  const { result } = exported;
  const isExcel = exported.name.endsWith('.xlsx');

  const share = async () => {
    setBusy('share');
    setError('');
    try {
      await shareFile(exported.name, exported.blob, { title: exported.title });
    } catch (e) {
      const msg = String((e as Error)?.message ?? '');
      if (!msg.toLowerCase().includes('cancel')) setError('No se pudo abrir el menú de compartir.');
    } finally {
      setBusy(null);
    }
  };

  const retrySave = async () => {
    setBusy('save');
    const r = await saveToDevice(exported.name, exported.blob);
    playAction(r.saved ? 'success' : 'error');
    onChange({ ...exported, result: r });
    setBusy(null);
  };

  return (
    <Modal title={result.saved ? 'Archivo guardado' : 'No se pudo guardar'} onClose={onClose}>
      <div className={`export-result ${result.saved ? 'ok' : 'fail'}`}>
        <span className="export-result-icon" aria-hidden="true">
          <Icon name={result.saved ? 'check' : 'file'} size={30} />
        </span>
        {result.saved ? (
          <>
            <p>Tu archivo quedó guardado en el teléfono:</p>
            <code className="export-path">{result.location}</code>
            {result.location.startsWith('Documentos') && (
              <p className="small muted">Lo encuentras en la app "Archivos" o "Mis archivos" del teléfono, en la carpeta Documentos › Alcancia.</p>
            )}
            {isExcel && <p className="small muted">💡 Para mayor seguridad, compártelo también a tu Drive o correo, por si pierdes el teléfono.</p>}
          </>
        ) : (
          <p className="muted">{result.error}</p>
        )}
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="form-actions">
        {result.saved ? (
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Listo
          </button>
        ) : (
          <button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={retrySave}>
            <Icon name="download" size={18} /> {busy === 'save' ? 'Guardando…' : 'Reintentar'}
          </button>
        )}
        <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={share}>
          <Icon name="share" size={18} /> {busy === 'share' ? 'Abriendo…' : 'Compartir'}
        </button>
      </div>
    </Modal>
  );
}
