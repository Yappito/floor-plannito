import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { getAppSettings, saveAppSettings, database, type AppSettings, type ProjectRow } from '../persistence/database';
import { useThemeStore } from '../state/themeStore';
import { OnboardingDialog } from '../ui/OnboardingDialog';
import { PlannerWorkspace } from './PlannerWorkspace';
import { ProjectHome } from './ProjectHome';
import { CommandProvider } from '../commands/CommandProvider';

interface ErrorBoundaryState { error: Error | null }

class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };
  static getDerivedStateFromError(error: Error): ErrorBoundaryState { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Floor Plannito failed safely', error, info); }
  render() {
    if (this.state.error) return (
      <main className="fatal-error">
        <div className="brand-mark brand-mark--large" aria-hidden="true"><i /><i /></div>
        <h1>The workspace could not open</h1>
        <p>Your browser-local data has not been intentionally changed. Reload to try again.</p>
        <button className="button button--primary" onClick={() => window.location.reload()}>Reload Floor Plannito</button>
      </main>
    );
    return this.props.children;
  }
}

function Application() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [activeProject, setActiveProject] = useState<ProjectRow | null>(null);
  const [startupError, setStartupError] = useState<string | null>(null);
  const theme = useThemeStore((s) => s.theme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    return () => { delete document.documentElement.dataset.theme; };
  }, [theme]);

  useEffect(() => {
    getAppSettings(database).then(setSettings).catch((error: unknown) => {
      setStartupError(error instanceof Error ? error.message : 'Browser storage is unavailable.');
    });
  }, []);

  if (startupError) return <main className="fatal-error"><h1>Local storage is unavailable</h1><p>{startupError}</p><p>Floor Plannito needs IndexedDB to keep plans in this browser.</p></main>;
  if (!settings) return <main className="loading-screen"><span className="brand-mark brand-mark--large" aria-hidden="true"><i /><i /></span><p>Opening your local workspace…</p></main>;

  const updateSettings = async (update: (current: AppSettings) => AppSettings) => {
    const next = update(settings);
    await saveAppSettings(database, next);
    setSettings(next);
  };

  const completeOnboarding = async (localProfile: Pick<AppSettings['localProfile'], 'displayName' | 'displayUnit'>) => {
    await updateSettings((current) => ({ ...current, onboardingComplete: true, localProfile: { ...current.localProfile, ...localProfile } }));
  };

  return (
    <CommandProvider shortcutSettings={settings.localProfile.shortcuts} onSaveShortcuts={(shortcuts) => updateSettings((current) => ({ ...current, localProfile: { ...current.localProfile, shortcuts } }))}>
      {activeProject
        ? <PlannerWorkspace db={database} project={activeProject} showTour={!settings.tours.editorCompleted} onTourComplete={() => updateSettings((current) => ({ ...current, tours: { ...current.tours, editorCompleted: true } }))} onBack={() => setActiveProject(null)} />
        : <>
          <ProjectHome db={database} displayName={settings.localProfile.displayName} displayUnit={settings.localProfile.displayUnit} showTour={settings.onboardingComplete && !settings.tours.homeCompleted} onTourComplete={() => updateSettings((current) => ({ ...current, tours: { ...current.tours, homeCompleted: true } }))} onOpen={setActiveProject} />
          {!settings.onboardingComplete && <OnboardingDialog onComplete={completeOnboarding} />}
        </>}
    </CommandProvider>
  );
}

export default function App() {
  return <ErrorBoundary><Application /></ErrorBoundary>;
}
