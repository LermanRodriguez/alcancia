import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AUTOLOCK_OPTIONS, useAuth } from '../auth/AuthContext';
import { changePassword, wipeAll } from '../auth/authService';
import {
  biometricInfo,
  disableBiometric,
  enableBiometric,
  getBiometricMethod,
  isBiometricEnabled,
  METHOD_LABEL,
  type BiometricInfo,
  type BiometricMethod,
} from '../auth/biometric';
import { ConfirmIdentity } from '../components/ConfirmIdentity';
import { identityRecentlyConfirmed } from '../auth/identity';
import { setChallengesEnabled, useChallengesEnabled } from '../lib/challengesToggle';
import { listChallenges } from '../db/challenges';
import { useChallengeChoice } from '../components/ChallengeChoice';
import {
  AUTO_FOLDER,
  autoBackupSupported,
  decryptBackup,
  deleteAllAutoBackups,
  getAutoBackupSettings,
  getAutoBackupState,
  isEncryptedBackup,
  KEEP_OPTIONS,
  listAutoBackups,
  runAutoBackup,
  setAutoBackupSettings,
  type AutoBackupFile,
  type AutoFreq,
} from '../lib/autoBackup';
import { NotificationSettingsForm } from '../components/NotificationSettingsForm';
import { db } from '../db/db';
import { hiddenGoals, trashedGoals } from '../db/visible';
import { deleteGoalForever, restoreFromTrash, setGoalHidden, TRASH_DAYS, trashDaysLeft } from '../db/repo';
import type { Goal } from '../db/types';
import { getDataKey } from '../db/encryption';
import { exportExcel, exportPDF, readExcelBackup, type RestorePreview } from '../lib/backup';
import { pickFile, stampedName } from '../lib/files';
import { useFileExport } from '../components/ExportResult';
import { moneyReal } from '../lib/format';
import { setPrivacy, usePrivacy } from '../lib/privacy';
import { getWidgetShowAmounts, setWidgetShowAmounts, widgetsSupported } from '../lib/widgets';
import { isScreenshotBlockOn, screenshotBlockSupported, setScreenshotBlock } from '../lib/secureScreen';
import { DEFAULT_REMINDER_DAYS, getLastBackupAt, getReminderDays, markBackupDone, REMINDER_OPTIONS, setReminderDays } from '../lib/backupReminder';
import {
  actionSoundsEnabled,
  DEFAULT_SOUND,
  getAchievementSound,
  playAction,
  playSound,
  setAchievementSound,
  setActionSoundsEnabled,
  SOUNDS,
  type SoundId,
} from '../lib/sounds';
import {
  describeSchedule,
  getNotificationSettings,
  notificationsSupported,
  sendTestNotification,
  type NotificationSettings,
} from '../lib/notifications';
import { addField, deleteField, moveField, renameField, setFieldVisible } from '../db/repo';
import type { FieldDef, FieldType, TableKind } from '../db/types';
import { Icon, type IconName } from '../components/Icon';
import { ConfirmDialog, Field, Form, Modal, PasswordInput, TEXT_INPUT_PROPS, capitalizeFirst, useToast } from '../components/ui';
import { ACCENTS, useTheme, type ThemeMode } from '../theme/theme';
import { errorMessage, ValidationError } from '../lib/validation';
import { APP_VERSION } from '../version';

type IdentityAction = 'biometric' | 'pdf' | 'excel' | 'restore' | 'hidden';
const IDENTITY_REASON: Record<IdentityAction, string> = {
  biometric: 'Para activar el desbloqueo biométrico',
  pdf: 'Para exportar tus datos a PDF',
  excel: 'Para exportar tus datos a Excel',
  restore: 'Para restaurar un respaldo',
  hidden: 'Para ver tus metas ocultas',
};

const TYPE_LABEL: Record<FieldType, string> = { text: 'Texto', number: 'Número', date: 'Fecha' };
const TABLE_LABEL: Record<TableKind, string> = { movements: 'Movimientos', budget: 'Presupuesto' };

export function SettingsPage({ onBack }: { onBack: () => void }) {
  const { user, logout, autoLockMinutes, setAutoLockMinutes, afterWipe } = useAuth();
  const { mode, setMode, accent, setAccent } = useTheme();
  const [table, setTable] = useState<TableKind>('movements');
  const [modal, setModal] = useState<'password' | 'wipe' | 'addField' | 'notifications' | 'hidden' | 'trash' | 'autoClear' | null>(null);
  const hiddenList = useLiveQuery(() => hiddenGoals(), []);
  const hiddenCount = hiddenList?.length ?? 0;
  const trashList = useLiveQuery(() => trashedGoals(), []);
  const trashCount = trashList?.length ?? 0;
  const challengesOn = useChallengesEnabled();
  const challengeCount = useLiveQuery(async () => (await listChallenges()).length, []) ?? 0;
  const [identityFor, setIdentityFor] = useState<IdentityAction | null>(null);
  const [busy, setBusy] = useState<IdentityAction | null>(null);
  const [restore, setRestore] = useState<RestorePreview | null>(null);
  const [notif, setNotif] = useState<NotificationSettings | null>(null);
  const [sound, setSound] = useState<SoundId>(DEFAULT_SOUND);
  const [actionsOn, setActionsOn] = useState(actionSoundsEnabled());
  const privacy = usePrivacy();
  const [shotsBlocked, setShotsBlocked] = useState(false);
  const [reminderDays, setReminderDaysState] = useState(DEFAULT_REMINDER_DAYS);
  const [lastBackup, setLastBackup] = useState<number | null>(null);
  const [widgetAmounts, setWidgetAmounts] = useState(false);
  const files = useFileExport();
  const choice = useChallengeChoice();
  const [encrypted, setEncrypted] = useState<File | null>(null);
  const [auto, setAuto] = useState(getAutoBackupSettings);
  const [autoFiles, setAutoFiles] = useState<AutoBackupFile[]>([]);
  const [autoBusy, setAutoBusy] = useState(false);
  const refreshAutoFiles = () => void listAutoBackups().then(setAutoFiles);
  const [bio, setBio] = useState<BiometricInfo & { enabled: boolean; method: BiometricMethod }>({
    available: false,
    canFingerprint: false,
    canFace: false,
    enabled: false,
    label: 'biometría',
    method: 'fingerprint',
  });
  const pendingMethod = useRef<BiometricMethod>('fingerprint');
  const toast = useToast();

  const fields = useLiveQuery(() => db.fields.where('table').equals(table).sortBy('order'), [table]);

  useEffect(() => {
    void getAchievementSound().then(setSound);
    void isScreenshotBlockOn().then(setShotsBlocked);
    void getReminderDays().then(setReminderDaysState);
    void getLastBackupAt().then(setLastBackup);
    void getWidgetShowAmounts().then(setWidgetAmounts);
    void getNotificationSettings().then(setNotif);
    refreshAutoFiles();
    void (async () => {
      const info = await biometricInfo();
      const method = await getBiometricMethod();
      // Si el método guardado ya no existe en el teléfono, se propone el que sí haya.
      const usable: BiometricMethod = (method === 'face' ? info.canFace : info.canFingerprint) ? method : info.canFingerprint ? 'fingerprint' : 'face';
      setBio({ ...info, enabled: await isBiometricEnabled(), method: usable });
    })();
  }, []);

  const onIdentityConfirmed = async (action: IdentityAction) => {
    if (action === 'hidden') {
      setModal('hidden');
      return;
    }
    if (action === 'biometric') {
      const key = getDataKey();
      if (!key) return;
      const method = pendingMethod.current;
      try {
        await enableBiometric(user!.username, key, method);
        setBio((b) => ({ ...b, enabled: true, method, label: METHOD_LABEL[method] }));
        toast.show(`Desbloqueo con ${METHOD_LABEL[method]} activado ✅`);
      } catch {
        toast.show(`No se activó el desbloqueo con ${METHOD_LABEL[method]}`);
      } finally {
        key.fill(0);
      }
      return;
    }
    // Con retos = respaldo completo para restaurar; sin retos = solo documento.
    const includeChallenges = action === 'pdf' || action === 'excel' ? await choice.ask(action) : true;
    if (includeChallenges === null) return;
    setBusy(action);
    try {
      if (action === 'pdf') {
        await files.exportFile(stampedName('alcancia-reporte', 'pdf'), await exportPDF(user!.username, { includeChallenges }), 'Reporte de Alcancía');
      } else if (action === 'excel') {
        const saved = await files.exportFile(stampedName('alcancia-respaldo', 'xlsx'), await exportExcel({ includeChallenges }), 'Respaldo de Alcancía');
        if (saved.saved) {
          await markBackupDone();
          setLastBackup(Date.now());
        }
      } else if (action === 'restore') {
        // Tipos amplios: algunas apps (WhatsApp, Drive, correo) entregan el Excel como "archivo genérico".
        const file = await pickFile(
          '.xlsx,.alcancia,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/zip,application/json,application/octet-stream',
        );
        if (!file) return;
        // Las copias automáticas vienen cifradas: se pide la contraseña con que se crearon.
        if (await isEncryptedBackup(file)) setEncrypted(file);
        else setRestore(await readExcelBackup(file));
      }
    } catch (err) {
      if (!String((err as Error)?.message).toLowerCase().includes('cancel')) toast.show(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      toast.show(errorMessage(err));
    }
  };

  const themes: [ThemeMode, string, IconName][] = [
    ['light', 'Claro', 'sun'],
    ['dark', 'Oscuro', 'moon'],
    ['system', 'Sistema', 'monitor'],
  ];

  return (
    <div className="page">
      <header className="topbar">
        <button className="icon-btn" onClick={onBack} aria-label="Volver">
          <Icon name="back" />
        </button>
        <h2 className="topbar-title">Configuración</h2>
        <span className="icon-btn-spacer" />
      </header>

      <section className="settings-section">
        <h3>Apariencia</h3>
        <div className="card">
          <div
            className="theme-picker sliding"
            role="radiogroup"
            aria-label="Tema"
            style={{ '--n': 3, '--idx': themes.findIndex(([v]) => v === mode) } as CSSProperties}
          >
            {themes.map(([value, label, icon]) => (
              <button key={value} role="radio" aria-checked={mode === value} className={mode === value ? 'active' : ''} onClick={() => setMode(value)}>
                <Icon name={icon} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <div className="accent-picker" role="radiogroup" aria-label="Color de acento">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={accent === a.id}
                className={`accent-swatch ${accent === a.id ? 'selected' : ''}`}
                onClick={() => setAccent(a.id)}
              >
                <span className="dot" style={{ background: a.swatch }}>
                  {accent === a.id && <Icon name="check" size={16} />}
                </span>
                {a.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="settings-section">
        <h3>Estructura de tablas</h3>
        <div className="card">
          <p className="small muted">Añade, renombra, ordena u oculta columnas. Los cambios aplican a todas tus metas.</p>
          <div className="segmented sliding" style={{ '--n': 2, '--idx': table === 'movements' ? 0 : 1 } as CSSProperties}>
            {(['movements', 'budget'] as const).map((t) => (
              <button key={t} type="button" className={table === t ? 'on-neutral' : ''} onClick={() => setTable(t)}>
                {TABLE_LABEL[t]}
              </button>
            ))}
          </div>
          <ul className="field-list">
            {fields?.map((f, i) => (
              <FieldRow
                key={f.id}
                field={f}
                first={i === 0}
                last={i === fields.length - 1}
                run={run}
              />
            ))}
          </ul>
          <button className="btn btn-ghost block" onClick={() => setModal('addField')}>
            <Icon name="plus" size={18} /> Añadir campo
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h3>Seguridad</h3>
        <div className="card list">
          <div className="list-row">
            <span className="row-gap">
              <Icon name="lock" size={18} /> Bloqueo automático
            </span>
            <select
              aria-label="Minutos de inactividad para bloquear"
              value={autoLockMinutes}
              onChange={(e) => run(() => setAutoLockMinutes(Number(e.target.value)))}
            >
              {AUTOLOCK_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
          </div>
          {bio.available && (
            <div className="list-row bio-row">
              <label className="bio-switch">
                <span className="row-gap">
                  <Icon name={bio.method === 'face' ? 'face' : 'fingerprint'} size={18} />
                  <span className="list-text">
                    Desbloqueo biométrico
                    <small className="muted">
                      {bio.enabled ? `Activo con ${METHOD_LABEL[bio.method]}` : 'Entra sin escribir la contraseña'}
                    </small>
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="switch"
                  checked={bio.enabled}
                  onChange={(e) => {
                    if (e.target.checked) {
                      pendingMethod.current = bio.method;
                      setIdentityFor('biometric');
                    } else
                      void run(async () => {
                        await disableBiometric();
                        setBio((b) => ({ ...b, enabled: false }));
                        toast.show('Desbloqueo biométrico desactivado');
                      });
                  }}
                />
              </label>
              {bio.canFingerprint && bio.canFace && (
                <div
                  className="segmented sliding bio-methods"
                  role="radiogroup"
                  aria-label="Método de desbloqueo"
                  style={{ '--n': 2, '--idx': bio.method === 'face' ? 1 : 0 } as CSSProperties}
                >
                  {(['fingerprint', 'face'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={bio.method === m}
                      className={bio.method === m ? 'on-neutral' : ''}
                      onClick={() => {
                        if (bio.method === m) return;
                        if (bio.enabled) {
                          // Cambiar de método reemplaza al anterior: se pide identidad y se activa el nuevo.
                          pendingMethod.current = m;
                          setIdentityFor('biometric');
                        } else setBio((b) => ({ ...b, method: m }));
                      }}
                    >
                      <Icon name={m === 'face' ? 'face' : 'fingerprint'} size={16} /> {m === 'face' ? 'Rostro' : 'Huella'}
                    </button>
                  ))}
                </div>
              )}
              {bio.method === 'face' && (
                <small className="hint">
                  En la mayoría de teléfonos Android el reconocimiento facial es menos seguro que la huella (una foto o alguien parecido podría pasar). Si tu
                  teléfono tiene huella, es la opción más segura.
                </small>
              )}
            </div>
          )}
          <label className="list-row">
            <span className="row-gap">
              <Icon name="eyeOff" size={18} />
              <span className="list-text">
                Modo privado
                <small className="muted">Oculta los montos en pantalla ($ •••••)</small>
              </span>
            </span>
            <input type="checkbox" className="switch" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />
          </label>
          {screenshotBlockSupported() && (
            <label className="list-row">
              <span className="row-gap">
                <Icon name="monitor" size={18} />
                <span className="list-text">
                  Bloquear capturas de pantalla
                  <small className="muted">Tampoco se verá el contenido en apps recientes</small>
                </span>
              </span>
              <input
                type="checkbox"
                className="switch"
                checked={shotsBlocked}
                onChange={(e) => {
                  const on = e.target.checked;
                  setShotsBlocked(on);
                  void run(() => setScreenshotBlock(on));
                }}
              />
            </label>
          )}
          <button className="list-row" onClick={() => setModal('password')}>
            <span className="row-gap">
              <Icon name="shield" size={18} /> Cambiar contraseña
            </span>
            <Icon name="next" size={16} />
          </button>
          <button className="list-row" onClick={() => setIdentityFor('hidden')}>
            <span className="row-gap">
              <Icon name="eyeOff" size={18} />
              <span className="list-text">
                Metas ocultas
                <small className="muted">{hiddenCount ? `Tienes ${hiddenCount} oculta${hiddenCount === 1 ? '' : 's'}` : 'No tienes metas ocultas'} · protegido</small>
              </span>
            </span>
            <Icon name="next" size={16} />
          </button>
          <button className="list-row" onClick={logout}>
            <span className="row-gap">
              <Icon name="logout" size={18} /> Cerrar sesión ({user?.username})
            </span>
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h3>Sonidos</h3>
        <div className="card">
          <label className="switch-row">
            <span className="list-text">
              <span className="row-gap">
                <Icon name="bell" size={18} /> Sonidos de acciones
              </span>
              <small className="muted">Al ingresar o retirar dinero, eliminar, deshacer, marcar comprados…</small>
            </span>
            <input
              type="checkbox"
              className="switch"
              checked={actionsOn}
              onChange={(e) => {
                const on = e.target.checked;
                setActionsOn(on);
                void setActionSoundsEnabled(on).then(() => on && playAction('deposit'));
              }}
            />
          </label>
          <div className="settings-divider" />
          <p className="small muted">Tono al desbloquear un logro (tócalo para escucharlo):</p>
          <div className="sound-grid" role="radiogroup" aria-label="Sonido de logros">
            {SOUNDS.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={sound === s.id}
                className={`sound-option ${sound === s.id ? 'selected' : ''}`}
                onClick={() => {
                  setSound(s.id);
                  playSound(s.id);
                  void setAchievementSound(s.id);
                }}
              >
                <span className="sound-emoji">{s.emoji}</span>
                <span>{s.name}</span>
                {sound === s.id && <Icon name="check" size={14} />}
              </button>
            ))}
          </div>
        </div>
      </section>

      {widgetsSupported() && (
        <section className="settings-section">
          <h3>Widgets</h3>
          <div className="card list">
            <label className="list-row">
              <span className="row-gap">
                <Icon name="eye" size={18} />
                <span className="list-text">
                  Mostrar montos en el widget
                  <small className="muted">Si está apagado, solo se ve el nombre y el %. En modo privado nunca se muestran.</small>
                </span>
              </span>
              <input
                type="checkbox"
                className="switch"
                checked={widgetAmounts}
                onChange={(e) => {
                  const on = e.target.checked;
                  setWidgetAmounts(on);
                  void run(() => setWidgetShowAmounts(on));
                }}
              />
            </label>
            <p className="small muted list-note">
              <Icon name="target" size={16} /> Para agregarlos: mantén presionada la pantalla de inicio → Widgets → Alcancía. Hay 3: Mi meta, Mis metas e
              Ingreso rápido.
            </p>
          </div>
        </section>
      )}

      <section className="settings-section">
        <h3>Notificaciones</h3>
        <div className="card list">
          <button className="list-row" onClick={() => setModal('notifications')}>
            <span className="row-gap">
              <Icon name="bell" size={18} />
              <span className="list-text">
                Mensajes de motivación
                <small className="muted">{notif ? describeSchedule(notif) : 'Sin configurar'}</small>
              </span>
            </span>
            <Icon name="next" size={16} />
          </button>
          {notificationsSupported() && notif && notif.frequency !== 'never' && (
            <button
              className="list-row"
              onClick={() =>
                run(async () => {
                  try {
                    await sendTestNotification();
                    toast.show('Te llegará una notificación en 5 segundos 🔔');
                  } catch {
                    toast.show('Activa el permiso de notificaciones en los ajustes del teléfono');
                  }
                })
              }
            >
              <span className="row-gap">
                <Icon name="bell" size={18} /> Enviar notificación de prueba
              </span>
            </button>
          )}
        </div>
      </section>

      <section className="settings-section">
        <h3>Retos</h3>
        <div className="card">
          <label className="switch-row">
            <span className="list-text">
              <span className="row-gap">
                <Icon name="game" size={18} /> Retos de ahorro
              </span>
              <small className="muted">52 semanas, racha diaria y redondeo. Aparece un botón 🎮 en el inicio.</small>
            </span>
            <input type="checkbox" className="switch" checked={challengesOn} onChange={(e) => setChallengesEnabled(e.target.checked)} />
          </label>
          {!challengesOn && challengeCount > 0 && (
            <small className="hint">Tus {challengeCount} retos siguen guardados; al activarlo vuelven a aparecer.</small>
          )}
        </div>
      </section>

      <section className="settings-section">
        <h3>Respaldo</h3>
        <div className="card list">
          <p className="small muted list-note">
            <Icon name="database" size={16} /> Tus datos están cifrados en este dispositivo. Haz respaldos para no perderlos si cambias de teléfono.
            {hiddenCount > 0 && `  Las ${hiddenCount} metas ocultas NO se incluyen en el Excel ni en el PDF.`}
          </p>
          <div className="list-row">
            <span className="row-gap">
              <Icon name="bell" size={18} />
              <span className="list-text">
                Recordarme hacer respaldo
                <small className="muted">
                  {lastBackup ? `Último respaldo: ${new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium' }).format(lastBackup)}` : 'Aún no has hecho ningún respaldo'}
                </small>
              </span>
            </span>
            <select
              aria-label="Frecuencia del recordatorio de respaldo"
              value={reminderDays}
              onChange={(e) => {
                const d = Number(e.target.value);
                setReminderDaysState(d);
                void run(() => setReminderDays(d));
              }}
            >
              {REMINDER_OPTIONS.map((o) => (
                <option key={o.days} value={o.days}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <button className="list-row" disabled={!!busy} onClick={() => setIdentityFor('pdf')}>
            <span className="row-gap">
              <Icon name="file" size={18} />
              <span className="list-text">
                Exportar reporte PDF
                <small className="muted">Para leer o imprimir</small>
              </span>
            </span>
            {busy === 'pdf' ? <span className="spinner" /> : <Icon name="download" size={18} />}
          </button>
          <button className="list-row" disabled={!!busy} onClick={() => setIdentityFor('excel')}>
            <span className="row-gap">
              <Icon name="table" size={18} />
              <span className="list-text">
                Exportar a Excel
                <small className="muted">Incluye respaldo restaurable</small>
              </span>
            </span>
            {busy === 'excel' ? <span className="spinner" /> : <Icon name="download" size={18} />}
          </button>
          <button className="list-row" disabled={!!busy} onClick={() => setIdentityFor('restore')}>
            <span className="row-gap">
              <Icon name="upload" size={18} />
              <span className="list-text">
                Restaurar respaldo
                <small className="muted">Excel o copia automática · reemplaza los datos actuales</small>
              </span>
            </span>
            {busy === 'restore' ? <span className="spinner" /> : <Icon name="next" size={16} />}
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h3>Respaldo automático</h3>
        <div className="card list">
          <label className="list-row">
            <span className="row-gap">
              <Icon name="shield" size={18} />
              <span className="list-text">
                Copias automáticas
                <small className="muted">Excel completo (con retos) cifrado con tu contraseña</small>
              </span>
            </span>
            <input
              type="checkbox"
              className="switch"
              checked={auto.enabled}
              onChange={(e) => {
                const next = { ...auto, enabled: e.target.checked };
                setAuto(next);
                setAutoBackupSettings(next);
              }}
            />
          </label>
          {auto.enabled && (
            <>
              <div className="list-row">
                <span className="row-gap">
                  <Icon name="calendar" size={18} /> Frecuencia
                </span>
                <select
                  aria-label="Frecuencia del respaldo automático"
                  value={auto.freq}
                  onChange={(e) => {
                    const next = { ...auto, freq: e.target.value as AutoFreq };
                    setAuto(next);
                    setAutoBackupSettings(next);
                  }}
                >
                  <option value="daily">Diario</option>
                  <option value="weekly">Semanal</option>
                  <option value="monthly">Mensual</option>
                </select>
              </div>
              <div className="list-row">
                <span className="row-gap">
                  <Icon name="archive" size={18} />
                  <span className="list-text">
                    Copias a conservar
                    <small className="muted">Al crear una nueva, se borra la más vieja</small>
                  </span>
                </span>
                <select
                  aria-label="Cantidad de copias a conservar"
                  value={auto.keep}
                  onChange={(e) => {
                    const next = { ...auto, keep: Number(e.target.value) };
                    setAuto(next);
                    setAutoBackupSettings(next);
                  }}
                >
                  {KEEP_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <p className="small muted list-note">
                <Icon name="file" size={16} />{' '}
                {autoBackupSupported()
                  ? autoFiles.length
                    ? `${autoFiles.length} ${autoFiles.length === 1 ? 'copia' : 'copias'} · ${formatBytes(autoFiles.reduce((s, f) => s + f.size, 0))} en Documentos/${AUTO_FOLDER}. Última: ${autoLabel(autoFiles[0].name)}.`
                    : `Aún no hay copias. Se crea al abrir la app cuando toque (${FREQ_LABEL[auto.freq]}) y solo si hubo cambios.`
                  : 'Las copias automáticas se guardan en el teléfono (en el navegador no están disponibles).'}
                {getAutoBackupState().lastError && ` ⚠️ ${getAutoBackupState().lastError}.`}
              </p>
              <button
                className="list-row"
                disabled={autoBusy || !autoBackupSupported()}
                onClick={async () => {
                  setAutoBusy(true);
                  const r = await runAutoBackup(user!.id, { force: true });
                  setAutoBusy(false);
                  refreshAutoFiles();
                  toast.show(r === 'created' ? 'Copia automática creada ✅' : r === 'unchanged' ? 'No hay cambios desde la última copia' : 'No se pudo crear la copia');
                }}
              >
                <span className="row-gap">
                  <Icon name="download" size={18} /> Hacer copia ahora
                </span>
                {autoBusy ? <span className="spinner" /> : <Icon name="next" size={16} />}
              </button>
              {autoFiles.length > 0 && (
                <button className="list-row danger" onClick={() => setModal('autoClear')}>
                  <span className="row-gap">
                    <Icon name="trash" size={18} /> Borrar copias automáticas
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      </section>

      <section className="settings-section">
        <h3>Datos</h3>
        <div className="card list">
          <button className="list-row" onClick={() => setModal('trash')}>
            <span className="row-gap">
              <Icon name="trash" size={18} />
              <span className="list-text">
                Papelera
                <small className="muted">{trashCount ? `${trashCount} meta${trashCount === 1 ? '' : 's'} · se borran a los ${TRASH_DAYS} días` : 'Vacía'}</small>
              </span>
            </span>
            <Icon name="next" size={16} />
          </button>
          <button className="list-row danger" onClick={() => setModal('wipe')}>
            <span className="row-gap">
              <Icon name="trash" size={18} /> Borrar todos los datos
            </span>
          </button>
        </div>
      </section>

      <p className="center small muted version">Alcancía v{APP_VERSION}</p>

      {modal === 'notifications' && (
        <Modal title="Mensajes de motivación" onClose={() => setModal(null)}>
          <NotificationSettingsForm
            initial={notif}
            submitLabel="Guardar"
            onSaved={async (granted) => {
              setNotif(await getNotificationSettings());
              setModal(null);
              toast.show(granted ? 'Notificaciones actualizadas 🔔' : 'Permiso denegado: actívalo en los ajustes del teléfono');
            }}
          />
        </Modal>
      )}
      {identityFor && (
        <ConfirmIdentity
          reason={IDENTITY_REASON[identityFor]}
          onConfirmed={() => void onIdentityConfirmed(identityFor)}
          onClose={() => setIdentityFor(null)}
        />
      )}
      {restore && (
        <ConfirmDialog
          title="Restaurar respaldo"
          confirmLabel="Restaurar"
          message={
            <>
              Respaldo del <strong>{new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeStyle: 'short' }).format(restore.createdAt)}</strong>. Revisa
              que estos totales coincidan con tus datos:
              <span className="restore-totals">
                <span>Metas</span>
                <strong>{restore.totals.goals}</strong>
                <span>Artículos de presupuesto</span>
                <strong>{restore.totals.items}</strong>
                <span>Movimientos</span>
                <strong>
                  {restore.totals.movements} ({restore.totals.depositCount} ingresos · {restore.totals.withdrawalCount} retiros)
                </strong>
                <span>Total ingresado</span>
                <strong className="text-success">{moneyReal(restore.totals.deposits)}</strong>
                <span>Total retirado</span>
                <strong className="text-danger">-{moneyReal(restore.totals.withdrawals)}</strong>
                <span>Ahorro total</span>
                <strong>{moneyReal(restore.totals.deposits - restore.totals.withdrawals)}</strong>
                <span>Retos</span>
                <strong>{restore.challenges === null ? 'No incluidos' : `${restore.challenges} (con su progreso)`}</strong>
              </span>
              <strong>Se reemplazarán todos tus datos actuales.</strong>
              {hiddenCount > 0 && (
                <span className="form-error restore-hidden-warning">
                  ⚠️ Tienes {hiddenCount} {hiddenCount === 1 ? 'meta oculta' : 'metas ocultas'} que no están en este respaldo: también se borrarán.
                </span>
              )}
              {trashCount > 0 && (
                <span className="form-error restore-hidden-warning">
                  🗑️ La papelera ({trashCount} {trashCount === 1 ? 'meta' : 'metas'}) también se vaciará.
                </span>
              )}
              {restore.challenges === null && challengeCount > 0 && (
                <span className="form-error restore-hidden-warning">
                  🎮 Este Excel se exportó sin retos: tus {challengeCount} {challengeCount === 1 ? 'reto' : 'retos'} actuales se borrarán.
                </span>
              )}
            </>
          }
          onConfirm={async () => {
            const after = await restore.apply();
            playAction('success');
            toast.show(`Respaldo restaurado y verificado ✅ ${after.movements} movimientos, ${after.goals} metas`);
          }}
          onClose={() => setRestore(null)}
        />
      )}
      {modal === 'hidden' && (
        <Modal title="Metas ocultas" onClose={() => setModal(null)}>
          <HiddenGoalsList goals={hiddenList ?? []} onShown={(name) => toast.show(`${name} vuelve a estar visible`)} onError={(m) => toast.show(m)}
            onExpired={() => {
              setModal(null);
              setIdentityFor('hidden');
            }}
          />
        </Modal>
      )}
      {modal === 'autoClear' && (
        <ConfirmDialog
          title="Borrar copias automáticas"
          confirmLabel="Borrar"
          message={<>Se borrarán las {autoFiles.length} copias de Documentos/{AUTO_FOLDER}. Tus datos en la app no se tocan.</>}
          onConfirm={async () => {
            const n = await deleteAllAutoBackups();
            refreshAutoFiles();
            toast.show(`${n} ${n === 1 ? 'copia borrada' : 'copias borradas'}`);
          }}
          onClose={() => setModal(null)}
        />
      )}
      {encrypted && (
        <DecryptBackupModal
          file={encrypted}
          onClose={() => setEncrypted(null)}
          onReady={(preview) => {
            setEncrypted(null);
            setRestore(preview);
          }}
        />
      )}
      {choice.node}
      {modal === 'trash' && (
        <Modal title="Papelera" onClose={() => setModal(null)}>
          <TrashList goals={trashList ?? []} onToast={toast.show} />
        </Modal>
      )}
      {modal === 'addField' && <AddFieldModal table={table} onClose={() => setModal(null)} />}
      {modal === 'password' && <ChangePasswordModal userId={user!.id} onClose={() => setModal(null)} onDone={() => toast.show('Contraseña actualizada')} />}
      {modal === 'wipe' && (
        <WipeModal
          userId={user!.id}
          onClose={() => setModal(null)}
          onDone={() => {
            try {
              localStorage.clear();
            } catch {
              /* ignorar */
            }
            afterWipe();
          }}
        />
      )}
      {files.node}
      {toast.node}
    </div>
  );
}

function FieldRow({ field, first, last, run }: { field: FieldDef; first: boolean; last: boolean; run: (fn: () => Promise<void>) => Promise<void> }) {
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [label, setLabel] = useState(field.label);

  return (
    <li className={`field-row ${field.visible ? '' : 'is-hidden'}`}>
      <div className="field-move">
        <button className="icon-btn sm" disabled={first} onClick={() => run(() => moveField(field.id!, -1))} aria-label={`Subir ${field.label}`}>
          <Icon name="up" size={16} />
        </button>
        <button className="icon-btn sm" disabled={last} onClick={() => run(() => moveField(field.id!, 1))} aria-label={`Bajar ${field.label}`}>
          <Icon name="down" size={16} />
        </button>
      </div>
      <div className="field-info">
        <strong>{field.label}</strong>
        <span className="small muted">
          {TYPE_LABEL[field.type]}
          {field.locked ? ' · obligatorio' : field.builtin ? ' · base' : field.required ? ' · personalizado, obligatorio' : ' · personalizado'}
        </span>
      </div>
      <div className="row-gap">
        <button
          className="icon-btn sm"
          disabled={field.locked}
          onClick={() => run(() => setFieldVisible(field.id!, !field.visible))}
          aria-label={field.visible ? `Ocultar ${field.label}` : `Mostrar ${field.label}`}
          title={field.locked ? 'Campo necesario para los cálculos' : undefined}
        >
          <Icon name={field.visible ? 'eye' : 'eyeOff'} size={16} />
        </button>
        <button className="icon-btn sm" onClick={() => setRenaming(true)} aria-label={`Renombrar ${field.label}`}>
          <Icon name="edit" size={16} />
        </button>
        {!field.builtin && (
          <button className="icon-btn sm danger" onClick={() => setDeleting(true)} aria-label={`Eliminar ${field.label}`}>
            <Icon name="trash" size={16} />
          </button>
        )}
      </div>

      {renaming && (
        <Modal title="Renombrar campo" onClose={() => setRenaming(false)}>
          <Form
            submitLabel="Guardar"
            onSubmit={async () => {
              await renameField(field.id!, label);
              setRenaming(false);
            }}
          >
            <Field label="Nombre">{(id) => <input id={id} {...TEXT_INPUT_PROPS} value={label} maxLength={30} autoFocus onChange={(e) => setLabel(capitalizeFirst(e.target.value))} />}</Field>
          </Form>
        </Modal>
      )}
      {deleting && (
        <ConfirmDialog
          title="Eliminar campo"
          message={`Se eliminará la columna "${field.label}" y sus valores en todas las metas.`}
          onConfirm={() => deleteField(field.id!)}
          onClose={() => setDeleting(false)}
        />
      )}
    </li>
  );
}

function AddFieldModal({ table, onClose }: { table: TableKind; onClose: () => void }) {
  const [label, setLabel] = useState('');
  const [type, setType] = useState<FieldType>('text');
  const [required, setRequired] = useState(false);
  return (
    <Modal title={`Nuevo campo · ${TABLE_LABEL[table]}`} onClose={onClose}>
      <Form
        submitLabel="Añadir campo"
        onSubmit={async () => {
          await addField(table, { label, type, required });
          onClose();
        }}
      >
        <Field label="Nombre del campo">
          {(id) => <input id={id} {...TEXT_INPUT_PROPS} value={label} maxLength={30} placeholder="Ej: Tienda, Notas…" autoFocus onChange={(e) => setLabel(capitalizeFirst(e.target.value))} />}
        </Field>
        <Field label="Tipo de dato">
          {(id) => (
            <select id={id} value={type} onChange={(e) => setType(e.target.value as FieldType)}>
              {(Object.keys(TYPE_LABEL) as FieldType[]).map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <label className="check">
          <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
          Campo obligatorio
        </label>
      </Form>
    </Modal>
  );
}

function ChangePasswordModal({ userId, onClose, onDone }: { userId: number; onClose: () => void; onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  return (
    <Modal title="Cambiar contraseña" onClose={onClose}>
      <Form
        submitLabel="Actualizar"
        onSubmit={async () => {
          await changePassword(userId, { current, password, confirm });
          onDone();
          onClose();
        }}
      >
        <Field label="Contraseña actual">{(id) => <PasswordInput id={id} value={current} onChange={setCurrent} autoComplete="current-password" />}</Field>
        <Field label="Nueva contraseña" hint="Mínimo 8 caracteres, con al menos una letra y un número.">
          {(id) => <PasswordInput id={id} value={password} onChange={setPassword} autoComplete="new-password" />}
        </Field>
        <Field label="Confirmar nueva contraseña">{(id) => <PasswordInput id={id} value={confirm} onChange={setConfirm} autoComplete="new-password" />}</Field>
      </Form>
    </Modal>
  );
}

function WipeModal({ userId, onClose, onDone }: { userId: number; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState('');
  return (
    <Modal title="Borrar todos los datos" onClose={onClose}>
      <Form
        submitLabel="Borrar definitivamente"
        submitTone="danger"
        onSubmit={async () => {
          await wipeAll(userId, password);
          onDone();
        }}
      >
        <p className="muted">Se eliminarán tu cuenta, todas las metas y movimientos de este dispositivo. No se puede deshacer.</p>
        <Field label="Confirma con tu contraseña">{(id) => <PasswordInput id={id} value={password} onChange={setPassword} autoComplete="current-password" />}</Field>
      </Form>
    </Modal>
  );
}

/** Lista de metas ocultas (solo se ve tras confirmar identidad). */
function HiddenGoalsList({
  goals,
  onShown,
  onError,
  onExpired,
}: {
  goals: Goal[];
  onShown: (name: string) => void;
  onError: (msg: string) => void;
  onExpired: () => void;
}) {
  if (!goals.length) return <p className="muted center pad">No tienes metas ocultas.</p>;
  return (
    <>
      <p className="small muted">Estas metas no aparecen en el inicio, estadísticas, logros, widgets, Excel ni PDF.</p>
      <ul className="hidden-goals">
        {goals.map((g) => (
          <li key={g.id}>
            <span className="goal-avatar" style={{ '--goal': g.color } as CSSProperties}>
              {g.emoji}
            </span>
            <strong>{g.name}</strong>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={async () => {
                // Si la confirmación caducó mientras la lista seguía abierta, se vuelve a pedir huella o contraseña.
                if (!identityRecentlyConfirmed()) return onExpired();
                try {
                  await setGoalHidden(g.id!, false);
                  onShown(g.name);
                } catch (err) {
                  onError(errorMessage(err));
                }
              }}
            >
              <Icon name="eye" size={16} /> Mostrar
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
const FREQ_LABEL: Record<AutoFreq, string> = { daily: 'cada día', weekly: 'cada semana', monthly: 'cada mes' };

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

/** "alcancia-auto-2026-12-02_1537.alcancia" → "02/12/2026 15:37" */
function autoLabel(name: string): string {
  const m = /(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})/.exec(name);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : name;
}

/** Pide la contraseña para abrir una copia automática cifrada y prepara la restauración. */
function DecryptBackupModal({ file, onClose, onReady }: { file: File; onClose: () => void; onReady: (p: RestorePreview) => void }) {
  const [password, setPassword] = useState('');
  return (
    <Modal title="Copia automática protegida" onClose={onClose}>
      <Form
        submitLabel="Abrir copia"
        onSubmit={async () => {
          if (!password) throw new ValidationError('Escribe la contraseña');
          const xlsx = await decryptBackup(file, password);
          setPassword('');
          onReady(await readExcelBackup(xlsx));
        }}
      >
        <p className="small muted">
          Esta copia está cifrada. Escribe la contraseña que tenía tu cuenta cuando se creó (si la cambiaste después, usa la anterior).
        </p>
        <Field label="Contraseña">{(id) => <PasswordInput id={id} value={password} onChange={setPassword} autoComplete="current-password" />}</Field>
      </Form>
    </Modal>
  );
}

/** Metas eliminadas: se pueden restaurar durante 30 días o borrar definitivamente. */
function TrashList({ goals, onToast }: { goals: Goal[]; onToast: (msg: string) => void }) {
  const [confirm, setConfirm] = useState<Goal | 'all' | null>(null);
  if (!goals.length) return <p className="muted center pad">La papelera está vacía. 🧹</p>;
  return (
    <>
      <p className="small muted">
        Las metas eliminadas se guardan aquí {TRASH_DAYS} días con su presupuesto y movimientos. No aparecen en estadísticas, Excel ni PDF.
      </p>
      <ul className="trash-list">
        {goals.map((g) => {
          const left = trashDaysLeft(g);
          return (
            <li key={g.id}>
              <span className="goal-avatar" style={{ '--goal': g.color } as CSSProperties}>
                {g.emoji}
              </span>
              <span className="trash-info">
                <strong>{g.name}</strong>
                <small className={left <= 3 ? 'text-danger' : 'muted'}>{left <= 1 ? 'Se borra hoy' : `Se borra en ${left} días`}</small>
              </span>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={async () => {
                  try {
                    await restoreFromTrash(g.id!);
                    playAction('undo');
                    onToast(`${g.name} restaurada ✅`);
                  } catch (err) {
                    onToast(errorMessage(err));
                  }
                }}
              >
                Restaurar
              </button>
              <button type="button" className="icon-btn danger" aria-label={`Borrar ${g.name} definitivamente`} onClick={() => setConfirm(g)}>
                <Icon name="trash" size={18} />
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="btn btn-ghost danger block" onClick={() => setConfirm('all')}>
        <Icon name="trash" size={18} /> Vaciar papelera
      </button>
      {confirm && (
        <ConfirmDialog
          title={confirm === 'all' ? 'Vaciar papelera' : 'Borrar definitivamente'}
          confirmLabel="Borrar para siempre"
          message={
            confirm === 'all' ? (
              <>Se borrarán para siempre {goals.length} meta{goals.length === 1 ? '' : 's'} con todos sus movimientos. No se puede deshacer.</>
            ) : (
              <>
                Se borrará para siempre <strong>{confirm.name}</strong> con todos sus movimientos. No se puede deshacer.
              </>
            )
          }
          onConfirm={async () => {
            const list = confirm === 'all' ? goals : [confirm];
            for (const g of list) await deleteGoalForever(g.id!);
            playAction('delete');
            onToast(list.length === 1 ? `"${list[0].name}" se borró definitivamente` : 'Papelera vaciada');
          }}
          onClose={() => setConfirm(null)}
        />
      )}
    </>
  );
}