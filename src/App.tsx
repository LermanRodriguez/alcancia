import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from './auth/AuthContext';
import { AchievementWatcher } from './components/AchievementWatcher';
import { UndoBar } from './components/UndoBar';
import { handleBack } from './lib/back';
import { clearDrafts, setDraft, usePersistentState, wasSessionRestored } from './lib/draft';
import { consumeLaunchAction, onWidgetAction, type WidgetAction } from './lib/widgets';
import { WidgetSync } from './components/WidgetSync';
import { purgeTrash } from './db/repo';
import { runAutoBackup } from './lib/autoBackup';
import { usePrivacy } from './lib/privacy';
import { refreshNotifications } from './lib/notifications';
import { AchievementsPage } from './pages/AchievementsPage';
import { AuthScreen } from './pages/AuthScreen';
import { GoalPage } from './pages/GoalPage';
import { GoalsPage } from './pages/GoalsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ChallengesPage } from './pages/ChallengesPage';
import { useChallengesEnabled } from './lib/challengesToggle';
import { StatsPage } from './pages/StatsPage';

type Route =
  | { name: 'goals' }
  | { name: 'goal'; id: number; nonce?: number }
  | { name: 'settings' }
  | { name: 'stats'; goalId?: number }
  | { name: 'achievements' }
  | { name: 'challenges' };

export default function App() {
  const { status, user } = useAuth();
  usePrivacy(); // al activar/desactivar el modo privado se redibuja toda la app
  const challengesOn = useChallengesEnabled();
  const [route, setRoute] = usePersistentState<Route>('app:route', { name: 'goals' });
  const routeRef = useRef(route);
  const [lastStatus, setLastStatus] = useState(status);

  // Al volver a entrar: si pasaron más de 20 min (o fue cierre manual) se vuelve al inicio;
  // si no, se conserva la pantalla en la que estaba.
  if (status !== lastStatus) {
    setLastStatus(status);
    if (status === 'ready' && !wasSessionRestored()) setRoute({ name: 'goals' });
  }

  useEffect(() => {
    routeRef.current = route;
    window.scrollTo(0, 0);
  }, [route]);

  // Reprograma las notificaciones motivacionales cada vez que se abre la app.
  useEffect(() => {
    void refreshNotifications();
  }, []);

  // Lo que lleva más de 30 días en la papelera se borra definitivamente (necesita la base desbloqueada).
  useEffect(() => {
    if (status === 'ready') void purgeTrash().catch(() => undefined);
  }, [status]);

  // Respaldo automático: unos segundos después de entrar (para no frenar la apertura), si ya toca.
  const userId = user?.id;
  useEffect(() => {
    if (status !== 'ready' || !userId) return;
    const t = window.setTimeout(() => void runAutoBackup(userId), 4000);
    return () => window.clearTimeout(t);
  }, [status, userId]);

  // Acciones que llegan desde los widgets (abrir meta / ir directo a "Ingresar ahorro").
  const [widgetAction, setWidgetAction] = useState<WidgetAction | null>(null);
  useEffect(() => {
    void consumeLaunchAction().then((a) => a && setWidgetAction(a));
    return onWidgetAction(setWidgetAction);
  }, []);
  useEffect(() => {
    if (status !== 'ready' || !widgetAction) return;
    const { action, goalId } = widgetAction;
    setWidgetAction(null);
    if (action === 'open' || goalId < 0) {
      setRoute({ name: 'goals' });
      return;
    }
    if (action === 'deposit') {
      clearDrafts(`movform:${goalId}:new:`);
      setDraft(`goal:${goalId}:tab`, 'movements');
      setDraft(`goal:${goalId}:movementEditor`, { mode: 'new', type: 'deposit' });
    }
    setRoute({ name: 'goal', id: goalId, nonce: Date.now() });
  }, [status, widgetAction, setRoute]);

  // Botón "atrás" de Android.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const sub = CapApp.addListener('backButton', () => {
      if (handleBack()) return;
      const r = routeRef.current;
      if (r.name === 'stats' && r.goalId !== undefined) setRoute({ name: 'goal', id: r.goalId });
      else if (r.name !== 'goals') setRoute({ name: 'goals' });
      else void CapApp.minimizeApp();
    });
    return () => {
      void sub.then((s) => s.remove());
    };
  }, []);

  if (status === 'loading') return <div className="splash" />;
  if (status !== 'ready') return <AuthScreen />;

  const home = () => setRoute({ name: 'goals' });
  let page: ReactNode;
  switch (route.name) {
    case 'goal':
      page = <GoalPage key={`${route.id}-${route.nonce ?? 0}`} goalId={route.id} onBack={home} onStats={() => setRoute({ name: 'stats', goalId: route.id })} />;
      break;
    case 'settings':
      page = <SettingsPage onBack={home} />;
      break;
    case 'achievements':
      page = <AchievementsPage onBack={home} />;
      break;
    case 'challenges':
      page = challengesOn ? <ChallengesPage onBack={home} onOpenGoal={(id) => setRoute({ name: 'goal', id })} /> : null;
      if (!page) page = <GoalsPage onOpen={(id) => setRoute({ name: 'goal', id })} onSettings={() => setRoute({ name: 'settings' })} onStats={() => setRoute({ name: 'stats' })} onAchievements={() => setRoute({ name: 'achievements' })} onChallenges={() => setRoute({ name: 'challenges' })} />;
      break;
    case 'stats': {
      const from = route.goalId;
      page = <StatsPage initialGoalId={from} onBack={() => setRoute(from !== undefined ? { name: 'goal', id: from } : { name: 'goals' })} />;
      break;
    }
    default:
      page = (
        <GoalsPage
          onOpen={(id) => setRoute({ name: 'goal', id })}
          onSettings={() => setRoute({ name: 'settings' })}
          onStats={() => setRoute({ name: 'stats' })}
          onAchievements={() => setRoute({ name: 'achievements' })}
          onChallenges={() => setRoute({ name: 'challenges' })}
        />
      );
  }

  return (
    <>
      {page}
      <AchievementWatcher />
      <WidgetSync />
      <UndoBar />
    </>
  );
}
