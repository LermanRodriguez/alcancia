import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { confirmPassword } from '../auth/authService';
import { biometricInfo, isBiometricEnabled, verifyWithBiometric } from '../auth/biometric';
import { Icon } from './Icon';
import { Field, Form, Modal, PasswordInput } from './ui';

/** Pide confirmar identidad (biometría si está activa, o contraseña) antes de una acción sensible. */
export function ConfirmIdentity({
  title = 'Confirma tu identidad',
  reason,
  onConfirmed,
  onClose,
}: {
  title?: string;
  reason: string;
  onConfirmed: () => void | Promise<void>;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const [password, setPassword] = useState('');
  const [bio, setBio] = useState<string | null>(null);
  const [bioError, setBioError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      if (await isBiometricEnabled()) {
        const info = await biometricInfo();
        if (alive) setBio(info.label);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const useBiometric = async () => {
    setBioError('');
    try {
      await verifyWithBiometric(reason);
      await onConfirmed();
      onClose();
    } catch {
      setBioError('No se pudo verificar. Usa tu contraseña.');
    }
  };

  return (
    <Modal title={title} onClose={onClose}>
      <p className="muted small identity-reason">
        <Icon name="shield" size={16} /> {reason}
      </p>
      {bio && (
        <>
          <button type="button" className="btn btn-primary block bio-btn" onClick={useBiometric}>
            <Icon name={bio === 'rostro' ? 'face' : 'fingerprint'} size={20} /> Usar {bio}
          </button>
          {bioError && <p className="form-error">{bioError}</p>}
          <div className="divider">
            <span>o con tu contraseña</span>
          </div>
        </>
      )}
      <Form
        submitLabel="Confirmar"
        onSubmit={async () => {
          await confirmPassword(user!.id, password);
          setPassword('');
          await onConfirmed();
          onClose();
        }}
      >
        <Field label="Contraseña">{(id) => <PasswordInput id={id} value={password} onChange={setPassword} autoComplete="current-password" />}</Field>
      </Form>
    </Modal>
  );
}
