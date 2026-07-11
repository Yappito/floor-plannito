import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { ProjectDocument } from '../domain/model';
import { createDocumentStore } from '../state/documentStore';
import { AutosaveController } from '../persistence/autosave';
import { ProjectConflictError, saveProject, type FloorPlanDatabase, type ProjectRow } from '../persistence/database';
import { PlanEditor } from '../editor2d/PlanEditor';
import { useWorkspaceStore } from '../state/workspaceStore';
import { ExportDialog } from '../ui/ExportDialog';
import { requestPersistentStorage } from '../persistence/storage';
import { GuidedTour, type GuidedTourStep } from '../ui/GuidedTour';

const ThreeDView = lazy(() => import('../editor3d/ThreeDView'));

interface PlannerWorkspaceProps {
  db: FloorPlanDatabase;
  project: ProjectRow;
  showTour: boolean;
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

export function PlannerWorkspace({ db, project, showTour, onTourComplete, onBack }: PlannerWorkspaceProps) {
  const store = useMemo(() => createDocumentStore(project.document, project.persistedRevision), [project]);
  const document = useStore(store, (state) => state.document);
  const saveStatus = useStore(store, (state) => state.saveStatus);
  const saveError = useStore(store, (state) => state.saveError);
  const previousDocument = useRef(document);
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [exportOpen, setExportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [storageMessage, setStorageMessage] = useState<string | null>(null);
  const [tourOpen, setTourOpen] = useState(showTour);
  const persistenceRequested = useRef(false);
  const autosave = useMemo(() => new AutosaveController<ProjectDocument>(project.persistedRevision, {
    save: async (value, revision) => (await saveProject(db, value, revision)).persistedRevision,
    isConflict: (error) => error instanceof ProjectConflictError,
    onChange: ({ status, error, persistedRevision }) => {
      if (status === 'saving') store.getState().markSaving();
      else if (status === 'saved') store.getState().markSaved(persistedRevision);
      else if (status === 'error' || status === 'conflict') store.getState().markSaveError(error, status === 'conflict');
    },
  }), [db, project.persistedRevision, store]);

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

  return (
    <main className="workspace-shell">
      <header className="workspace-bar">
        <button className="icon-button" onClick={() => void leave()} aria-label="Back to projects">←</button>
        <div className="workspace-title">
          <label htmlFor="project-name">Project name</label>
          <input id="project-name" value={document.metadata.name} onChange={(event) => changeName(event.target.value)} />
        </div>
        <div className={`save-state save-state--${saveStatus}`} role="status">
          <span aria-hidden="true" /> {saveStatus === 'saved' ? 'Saved locally' : saveStatus === 'dirty' ? 'Unsaved changes' : saveStatus === 'saving' ? 'Saving locally…' : saveStatus === 'conflict' ? 'Save conflict' : 'Save failed'}
        </div>
        <div className="segmented workspace-view-toggle" data-tour="editor-view-toggle" aria-label="Workspace view"><button className={viewMode === '2d' ? 'is-active' : ''} aria-pressed={viewMode === '2d'} onClick={() => setViewMode('2d')}>2D</button><button className={viewMode === '3d' ? 'is-active' : ''} aria-pressed={viewMode === '3d'} onClick={() => setViewMode('3d')}>3D</button></div>
        <button className="top-action tour-replay" onClick={() => { setViewMode('2d'); setTourOpen(true); }}>Tour</button>
        <button className="top-action" title="Keyboard shortcuts" onClick={() => setHelpOpen(true)}>Help</button>
        <button className="top-action" data-tour="editor-export" onClick={() => setExportOpen(true)}>Export</button>
        <button className="top-action" onClick={() => void autosave.flush()}>Save now</button>
      </header>
      {saveError && <div className="workspace-error" role="alert">{saveError}</div>}
      {storageMessage && <div className="workspace-error" role="status">{storageMessage}</div>}
      <div className="workspace-body">
        {viewMode === '2d' ? <PlanEditor db={db} store={store} onSave={() => autosave.flush()} /> : <Suspense fallback={<div className="loading-screen"><p>Loading local 3D preview…</p></div>}><ThreeDView store={store} /></Suspense>}
      </div>
      {exportOpen && <ExportDialog db={db} document={document} activeLayerId={useWorkspaceStore.getState().activeLayerId ?? document.layers[0].id} flush={() => autosave.flush()} onClose={() => setExportOpen(false)} />}
      {helpOpen && <div className="dialog-backdrop"><section className="editor-dialog editor-dialog--small shortcuts-dialog" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title"><div className="eyebrow">Reference</div><h2 id="shortcuts-title">Keyboard shortcuts</h2><dl><div><dt>V / W</dt><dd>Select / wall tool</dd></div><div><dt>Ctrl/⌘ Z</dt><dd>Undo; add Shift to redo</dd></div><div><dt>Ctrl/⌘ D</dt><dd>Duplicate selection</dd></div><div><dt>Delete</dt><dd>Delete selection</dd></div><div><dt>Arrow keys</dt><dd>Nudge; Shift for larger step</dd></div><div><dt>Space + drag</dt><dd>Pan the plan</dd></div><div><dt>Escape</dt><dd>Cancel the current tool</dd></div></dl><div className="dialog-actions"><button autoFocus className="button button--primary" onClick={() => setHelpOpen(false)}>Close</button></div></section></div>}
      {tourOpen && <GuidedTour ariaLabel="Editor tour" steps={EDITOR_TOUR_STEPS} onComplete={() => { setTourOpen(false); void onTourComplete().catch(() => setStorageMessage('The tour preference could not be saved in browser storage.')); }} />}
    </main>
  );
}
