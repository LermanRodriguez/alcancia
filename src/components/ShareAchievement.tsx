import { useEffect, useState } from 'react';
import { renderAchievementImage, type AchievementImageData } from '../lib/achievementImage';
import { deliverFile } from '../lib/files';
import { errorMessage } from '../lib/validation';
import { Icon } from './Icon';
import { Modal } from './ui';

/** Muestra la imagen de "meta cumplida" y permite compartirla en estados o guardarla. */
export function ShareAchievementModal({ data, onClose }: { data: AchievementImageData; onClose: () => void }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let objectUrl = '';
    let alive = true;
    renderAchievementImage(data)
      .then((b) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(b);
        setBlob(b);
        setUrl(objectUrl);
      })
      .catch((e) => setError(errorMessage(e)));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [data]);

  const share = async () => {
    if (!blob) return;
    setBusy(true);
    try {
      await deliverFile(`meta-cumplida-${data.goalName}.png`, blob, {
        title: '¡Meta cumplida!',
        text: `¡Cumplí mi meta "${data.goalName}"! 🎉🏆`,
      });
    } catch (e) {
      if (!String((e as Error)?.message).toLowerCase().includes('cancel')) setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="¡Presume tu logro! 🏆" onClose={onClose}>
      <div className="achievement-preview">
        {url ? <img src={url} alt={`Imagen de meta cumplida: ${data.goalName}`} /> : <div className="achievement-skeleton" />}
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cerrar
        </button>
        <button type="button" className="btn btn-primary" disabled={!blob || busy} onClick={share}>
          <Icon name="share" size={18} /> {busy ? 'Abriendo…' : 'Compartir'}
        </button>
      </div>
      <p className="small muted center">Compártela en tus estados de WhatsApp, Instagram o guárdala en tu galería.</p>
    </Modal>
  );
}
