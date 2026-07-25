import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { ProjectDocument } from '../domain/model';
import { createDocumentStore } from '../state/documentStore';
import { AutosaveController } from '../persistence/autosave';
import { ProjectConflictError, saveProject, updateProjectViewState, type FloorPlanDatabase, type ProjectRow } from '../persistence/database';
import { PlanEditor } from '../editor2d/PlanEditor';
import type { ViewportCamera } from '../editor2d/viewport';
import { useWorkspaceStore } from '../state/workspaceStore';
import { useProModeStore, useEffectiveProMode } from '../state/proModeStore';
import { ExportDialog } from '../ui/ExportDialog';
import { requestPersistentStorage } from '../persistence/storage';
import { GuidedTour, type GuidedTourStep } from '../ui/GuidedTour';
import { CommandButton, CommandMenu, useCommandRegistrations } from '../commands/CommandProvider';
import { ThemeToggle } from '../ui/ThemeToggle';
import { ProBadge } from '../ui/ProBadge';
import { writeBackup, getAutoBackupState, subscribeAutoBackup, requestBackupFolder, revokeBackupFolder, setAutoBackupError, type AutoBackupState } from '../exports/autoBackup';
import { createProjectArchive } from '../portable/projectArchive';

const ThreeDView = lazy(() => import('../editor3d/ThreeDView'));

interface PlannerWorkspaceProps {
  db: FloorPlanDatabase;
  project: ProjectRow;
  showTour: boolean;
  profileProMode: boolean;
  onToggleProfileProMode: (value: boolean) => void;
  onTourComplete: () => Promise<void>;
  onBack: () => void;
}

const EDITOR_TOUR_STEPS: GuidedTourStep[] = [
  { dataTour: 'editor-tools', title: 'Draw and annotate', body: 'Choose walls, openings, furniture, dimensions, and other drawing tools from this rail.', placement: 'right' },
  { dataTour: 'editor-import', title: 'Bring in an existing plan', body: 'Import a PDF or image, then go straight to scale calibration.', placement: 'right' },
  { dataTour: 'editor-canvas', title: 'Work on a measured canvas', body: 'Draw with snapping, use the wheel to zoom, and hold Space while dragging to pan.', placement: 'bottom' },
  { dataTour: 'editor-inspector', title: 'Layers and properties', body: 'Manage floors and edit precise properties for the current selection here.', placement: 'left' },
  { dataTour: 'editor-view-toggle', title: 'Switch between 2D and 3D', body: 'Edit in 2D, then inspect the same local project in the 3D preview.', placement: 'bottom' },
  { dataTour: 'editor-export', title: 'Export and back up', body: 'Download an editable project backup or presentation files after important changes.', placement: 'bottom' },
];

type ViewMode = '2d' | '3d' | 'split';

interface ProjectViewState {
  cameraX: number;
  cameraY: number;
  cameraZoom: number;
  activeLayerId: string | null;
  viewMode: ViewMode;
}

export function PlannerWorkspace({ db, project, showTour, profileProMode, onToggleProfileProMode, onTourComplete, onBack }: PlannerWorkspaceProps) {
  const store = useMemo(() => createDocumentStore(project.document, project.persistedRevision), [project]);

  // Sync pro mode state on mount and when profile default or project changes
  useEffect(() => {
    useProModeStore.getState().setProfileDefault(profileProMode);
    useProModeStore.getState().setProjectOverride(project.document.settings.proMode ?? null);
  }, [profileProMode, project]);
  const document = useStore(store, (state) => state.document);
  const saveStatus = useStore(store, (state) => state.saveStatus);
  const saveError = useStore(store, (state) => state.saveError);
  const previousDocument = useRef(document);
  const [viewMode, setViewMode] = useState<ViewMode>('2d');
  const [exportOpen, setExportOpen] = useState(false);
  const [storageMessage, setStorageMessage] = useState<string | null>(null);
  const [autoBackupState, setAutoBackupState] = useState<AutoBackupState>(getAutoBackupState);
  const [tourOpen, setTourOpen] = useState(showTour);
  const persistenceRequested = useRef(false);
  const autosave = useMemo(() => new AutosaveController<ProjectDocument>(project.persistedRevision, {
    save: async (value, revision) => (await saveProject(db, value, revision)).persistedRevision,
    isConflict: (error) => error instanceof ProjectConflictError,
    onChange: ({ status, error, persistedRevision }) => {
      if (status === 'saving') store.getState().markSaving();
      else if (status === 'saved') {
        store.getState().markSaved(persistedRevision);
        // Fire auto-backup after successful IndexedDB save
        const ab = getAutoBackupState();
        if (ab.permissionGranted && ab.supported) {
          const doc = store.getState().document;
          createProjectArchive(db, doc).then((blob) => writeBackup(blob)).catch((err) => {
            // Surface archive creation failures but do not block the save flow
            setAutoBackupError(`Backup archive creation failed: ${(err as Error).message}`);
          });
        }
      } else if (status === 'error' || status === 'conflict') store.getState().markSaveError(error, status === 'conflict');
    },
  }), [db, project.persistedRevision, store]);

  // View-state persistence
  const initialViewState = useMemo<ProjectViewState | null>(() => {
    if (!project.viewState) return null;
    try { return JSON.parse(project.viewState) as ProjectViewState; }
    catch { return null; }
  }, [project.viewState]);
  const initialCamera: ViewportCamera | undefined = initialViewState
    ? { x: initialViewState.cameraX, y: initialViewState.cameraY, zoom: initialViewState.cameraZoom }
    : undefined;
  const cameraRef = useRef<ViewportCamera | null>(null);
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const saveViewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleCameraChange = useCallback((cam: ViewportCamera) => {
    cameraRef.current = cam;
    if (saveViewTimerRef.current) clearTimeout(saveViewTimerRef.current);
    saveViewTimerRef.current = setTimeout(() => {
      const workspaceState = useWorkspaceStore.getState();
      const vs: ProjectViewState = {
        cameraX: cam.x, cameraY: cam.y, cameraZoom: cam.zoom,
        activeLayerId: workspaceState.activeLayerId,
        viewMode: viewModeRef.current,
      };
      updateProjectViewState(db, project.id, JSON.stringify(vs)).catch(() => {});
    }, 500);
  }, [db, project.id]);

  // Restore view state on mount
  const viewStateRestoredRef = useRef(false);
  useEffect(() => {
    if (!viewStateRestoredRef.current && initialViewState) {
      viewStateRestoredRef.current = true;
      // Restore viewMode and activeLayerId (camera is passed via initialCamera prop)
      setViewMode(initialViewState.viewMode);
      const targetLayer = document.layers.find((l) => l.id === initialViewState.activeLayerId);
      if (targetLayer) useWorkspaceStore.getState().setActiveLayer(targetLayer.id);
    }
  }, [document.layers, initialViewState]);

  // Save view state on unmount
  useEffect(() => () => {
    if (saveViewTimerRef.current) clearTimeout(saveViewTimerRef.current);
    const cam = cameraRef.current;
    if (!cam) return;
    const workspaceState = useWorkspaceStore.getState();
    const vs: ProjectViewState = {
      cameraX: cam.x, cameraY: cam.y, cameraZoom: cam.zoom,
      activeLayerId: workspaceState.activeLayerId,
      viewMode: viewModeRef.current,
    };
    updateProjectViewState(db, project.id, JSON.stringify(vs)).catch(() => {});
  }, [db, project.id]);

  useEffect(() => store.subscribe((state) => {
    if (state.document !== previousDocument.current) {
      previousDocument.current = state.document;
      autosave.schedule(state.document);
      if (!persistenceRequested.current) {
        persistenceRequested.current = true;
        void requestPersistentStorage().then((granted) => {
          if (granted === false) setStorageMessage('Browser persistence was not granted. Keep regular project backups.');
        }).catch(() => setStorageMessage('Persistent storage could not be requested. Keep regular project backups.'));
      }
    }
  }), [autosave, store]);

  // Subscribe to auto-backup state changes
  useEffect(() => subscribeAutoBackup(setAutoBackupState), []);

  useEffect(() => () => autosave.cancel(), [autosave]);
  useEffect(() => () => useWorkspaceStore.getState().reset(), []);

  const changeName = (name: string) => store.getState().execute('Rename project', (draft) => {
    draft.metadata.name = name || 'Untitled plan';
  });

  const leave = async () => {
    await autosave.flush();
    const status = store.getState().saveStatus;
    if (status === 'saved') onBack();
  };

  const effectiveProMode = useEffectiveProMode();

  useCommandRegistrations([
    ['workspace.back', { handler: leave }],
    ['project.save', { handler: () => autosave.flush() }],
    ['project.export', { handler: () => setExportOpen(true) }],
    ['help.editorTour', { handler: () => { setViewMode('2d'); setTourOpen(true); } }],
    ['view.plan2d', { handler: () => setViewMode('2d'), active: viewMode === '2d' }],
    ['view.preview3d', { handler: () => setViewMode('3d'), active: viewMode === '3d' }],
    ['view.split', { handler: () => setViewMode('split'), active: viewMode === 'split' }],
    ['app.toggleProMode', {
      handler: () => {
        const next = !effectiveProMode;
        // Toggle project override only. The profile default is set via
        // the app settings (OnboardingDialog / Settings) independently.
        store.getState().updateSettings({ proMode: next });
        useProModeStore.getState().setProjectOverride(next);
        onToggleProfileProMode(next);
      },
      active: effectiveProMode,
    }],
  ]);

  return (
    <main className="workspace-shell">
      <header className="workspace-bar">
        <CommandButton commandId="workspace.back" className="icon-button" aria-label="Back to projects">←</CommandButton>
        <div className="workspace-title">
          <label htmlFor="project-name">Project name</label>
          <input id="project-name" value={document.metadata.name} onChange={(event) => changeName(event.target.value)} />
        </div>
        <div className={`save-state save-state--${saveStatus}`} role="status">
          <span aria-hidden="true" /> {saveStatus === 'saved' ? 'Saved locally' : saveStatus === 'dirty' ? 'Unsaved changes' : saveStatus === 'saving' ? 'Saving locally…' : saveStatus === 'conflict' ? 'Save conflict' : 'Save failed'}
        </div>
        <div className="segmented workspace-view-toggle" data-tour="editor-view-toggle" aria-label="Workspace view"><CommandButton commandId="view.plan2d" className={viewMode === '2d' ? 'is-active' : ''} aria-pressed={viewMode === '2d'}>2D</CommandButton><CommandButton commandId="view.split" className={viewMode === 'split' ? 'is-active' : ''} aria-pressed={viewMode === 'split'}>Split</CommandButton><CommandButton commandId="view.preview3d" className={viewMode === '3d' ? 'is-active' : ''} aria-pressed={viewMode === '3d'}>3D</CommandButton></div>
        <ThemeToggle />
        <ProBadge />
        <CommandMenu />
        <CommandButton commandId="help.editorTour" className="top-action tour-replay">Tour</CommandButton>
        <CommandButton commandId="app.shortcutSettings" className="top-action">Shortcuts</CommandButton>
        <CommandButton commandId="project.export" className="top-action" data-tour="editor-export" />
        <CommandButton commandId="project.save" className="top-action" />
        {autoBackupState.supported && (
          <button
            className="top-action"
            onClick={autoBackupState.permissionGranted ? revokeBackupFolder : requestBackupFolder}
            title={autoBackupState.permissionGranted ? `Backup to: ${autoBackupState.folderName ?? 'selected folder'}` : 'Choose backup folder'}
            aria-label={autoBackupState.permissionGranted ? 'Remove backup folder permission' : 'Choose backup folder'}
          >
            {autoBackupState.permissionGranted ? '💾' : '📁'}
          </button>
        )}
      </header>
      {saveError && <div className="workspace-error" role="alert">{saveError}</div>}
      {storageMessage && <div className="workspace-error" role="status">{storageMessage}</div>}
      {autoBackupState.error && <div className="workspace-error" role="alert">{autoBackupState.error}</div>}
      {autoBackupState.lastBackup && !autoBackupState.error && (
        <div className="workspace-status" role="status">
          Last backup: {new Date(autoBackupState.lastBackup).toLocaleString()}
        </div>
      )}
      <div className={`workspace-body${viewMode === 'split' ? ' workspace-body--split' : ''}`}>
        {viewMode === 'split' ? <>
          <div className="workspace-split-pane"><PlanEditor db={db} store={store} initialCamera={initialCamera} onCameraChange={handleCameraChange} /></div>
          <div className="workspace-split-divider" />
          <div className="workspace-split-pane"><Suspense fallback={<div className="loading-screen"><p>Loading local 3D preview…</p></div>}><ThreeDView store={store} /></Suspense></div>
        </> : viewMode === '2d' ? <PlanEditor db={db} store={store} initialCamera={initialCamera} onCameraChange={handleCameraChange} /> : <Suspense fallback={<div className="loading-screen"><p>Loading local 3D preview…</p></div>}><ThreeDView store={store} /></Suspense>}
      </div>
      {exportOpen && <ExportDialog db={db} document={document} activeLayerId={useWorkspaceStore.getState().activeLayerId ?? document.layers[0].id} flush={() => autosave.flush()} onClose={() => setExportOpen(false)} />}
      {tourOpen && <GuidedTour ariaLabel="Editor tour" steps={EDITOR_TOUR_STEPS} onComplete={() => { setTourOpen(false); void onTourComplete().catch(() => setStorageMessage('The tour preference could not be saved in browser storage.')); }} />}
    </main>
  );
}
