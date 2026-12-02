import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { biometricInfo, isBiometricEnabled } from '../auth/biometric';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { NotificationSettingsForm } from '../components/NotificationSettingsForm';
import { Field, Form, PasswordInput } from '../components/ui';
import { getNotificationSettings } from '../lib/notifications';
import { APP_VERSION } from '../version';

export function AuthScreen() {
  const { status, login, loginBiometric, register } = useAuth();
  const isSetup = status === 'setup';
  // En el registro, primero se configuran las notificaciones.
  const [step, setStep] = useState<'notifications' | 'account'>('notifications');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [bio, setBio] = useState<string | null>(null);
  const [bioError, setBioError] = useState('');

  useEffect(() => {
    if (!isSetup) return;
    // Si ya configuró las notificaciones antes (p. ej. volvió atrás), salta al registro.
    void getNotificationSettings().then((s) => s && setStep('account'));
  }, [isSetup]);

  const tryBiometric = async () => {
    setBioError('');
    try {
      await loginBiometric();
    } catch {
      setBioError('No se pudo desbloquear. Ingresa con tu contraseña.');
    }
  };

  useEffect(() => {
    if (isSetup) return;
    let alive = true;
    (async () => {
      if (!(await isBiometricEnabled())) return;
      const info = await biometricInfo();
      if (!alive) return;
      setBio(info.label);
      void tryBiometric(); // abre el prompt automáticamente
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSetup]);

  if (isSetup && step === 'notifications') {
    return (
      <main className="auth">
        <div className="auth-card">
          <div className="auth-brand">
            <Logo size={56} />
            <h1>Bienvenido a Alcancía</h1>
            <p className="muted">Antes de empezar: ¿quieres recibir mensajes cortos de motivación para ahorrar?</p>
          </div>
          <div className="steps" aria-label="Paso 1 de 2">
            <span className="on" />
            <span />
          </div>
          <NotificationSettingsForm submitLabel="Continuar" onSaved={() => setStep('account')} />
          <p className="auth-foot muted">Puedes cambiar esto cuando quieras en Configuración.</p>
          <Credit />
        </div>
      </main>
    );
  }

  return (
    <main className="auth">
      <div className="auth-card">
        <div className="auth-brand">
          <Logo size={56} />
          <h1>Alcancía</h1>
          <p className="muted">{isSetup ? 'Crea tu cuenta local para proteger tus ahorros.' : 'Bienvenido de nuevo. Ingresa para continuar.'}</p>
        </div>
        {isSetup && (
          <div className="steps" aria-label="Paso 2 de 2">
            <span className="on" />
            <span className="on" />
          </div>
        )}
        {bio && (
          <>
            <button type="button" className="btn btn-primary block bio-btn" onClick={tryBiometric}>
              <Icon name={bio === 'rostro' ? 'face' : 'fingerprint'} size={22} /> Desbloquear con {bio}
            </button>
            {bioError && <p className="form-error">{bioError}</p>}
            <div className="divider">
              <span>o con tu contraseña</span>
            </div>
          </>
        )}
        <Form
          submitLabel={isSetup ? 'Crear cuenta' : 'Ingresar'}
          submitTone={bio ? 'success' : 'primary'}
          onSubmit={async () => {
            try {
              if (isSetup) await register(username, password, confirm);
              else await login(username, password);
            } finally {
              setPassword('');
              setConfirm('');
            }
          }}
          extraActions={
            isSetup && (
              <button type="button" className="btn btn-ghost" onClick={() => setStep('notifications')}>
                Atrás
              </button>
            )
          }
        >
          <Field label="Usuario">
            {(id) => (
              <input
                id={id}
                value={username}
                maxLength={30}
                autoComplete="username"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => setUsername(e.target.value)}
              />
            )}
          </Field>
          <Field label="Contraseña" hint={isSetup ? 'Mínimo 8 caracteres, con al menos una letra y un número.' : undefined}>
            {(id) => <PasswordInput id={id} value={password} onChange={setPassword} autoComplete={isSetup ? 'new-password' : 'current-password'} />}
          </Field>
          {isSetup && (
            <Field label="Confirmar contraseña">
              {(id) => <PasswordInput id={id} value={confirm} onChange={setConfirm} autoComplete="new-password" />}
            </Field>
          )}
        </Form>
        <p className="auth-foot muted">
          <Icon name="lock" size={13} /> Tus datos se guardan cifrados solo en este dispositivo. Funciona sin internet.
        </p>
        <Credit />

      </div>
    </main>
  );
}

function Credit() {
  return (
    <p className="credit">
      Desarrollado por <span>Lerman Maestre</span>
      <small className="app-version">Versión {APP_VERSION}</small>
    </p>
  );
}