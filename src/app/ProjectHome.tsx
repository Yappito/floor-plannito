import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DisplayUnit } from '../domain/model';
import {
  createProject,
  deleteProject,
  duplicateProject,
  listProjects,
  loadProject,
  renameProject,
  updateProjectMeta,
  type FloorPlanDatabase,
  type ProjectRow,
  type ProjectSummary,
} from '../persistence/database';
import { PrivacyNotice } from '../ui/PrivacyNotice';
import { useFocusTrap } from '../ui/useFocusTrap';
import { createProjectArchive, importProjectArchive } from '../portable/projectArchive';
import { downloadBlob, sanitizeDownloadName } from '../exports/download';
import { getStorageEstimate, requestPersistentStorage, type StorageEstimate } from '../persistence/storage';
import { GuidedTour, type GuidedTourStep } from '../ui/GuidedTour';
import { CommandButton, CommandMenu, useCommandRegistrations } from '../commands/CommandProvider';
import { createDemoApartmentDocument, PROJECT_TEMPLATES, type ProjectTemplate } from '../domain/templates';

interface ProjectHomeProps {
  db: FloorPlanDatabase;
  displayName: string | null;
  displayUnit: DisplayUnit;
  showTour: boolean;
  onTourComplete: () => Promise<void>;
  onOpen: (project: ProjectRow) => void;
}

const formatDate = (date: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date));

const HOME_TOUR_STEPS: GuidedTourStep[] = [
  { dataTour: 'home-project-actions', title: 'Start with a plan', body: 'Create a new project or restore an exported .floorplannito project file.', placement: 'bottom' },
  { dataTour: 'home-local-storage', title: 'Private, browser-local storage', body: 'Plans stay in this browser. This status shows how much local storage is available.', placement: 'bottom' },
  { dataTour: 'home-project-backups', title: 'Keep exported backups', body: 'Open project cards here and export a backup after important changes. Clearing browser data can remove local plans.', placement: 'top' },
];

export function ProjectHome({ db, displayName, displayUnit, showTour, onTourComplete, onOpen }: ProjectHomeProps) {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [storage, setStorage] = useState<StorageEstimate | null>(null);
  const [replayTour, setReplayTour] = useState(false);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'updatedAt' | 'name' | 'createdAt'>('updatedAt');
  const [showTemplates, setShowTemplates] = useState(false);
  const templateDialogRef = useFocusTrap<HTMLDivElement>(showTemplates);
  const archiveInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      setProjects(await listProjects(db));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read local projects.');
    } finally {
      setLoading(false);
    }
  }, [db]);

  useEffect(() => { void refresh(); void getStorageEstimate().then(setStorage).catch(() => setStorage(null)); }, [refresh]);

  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await operation();
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const create = (template?: ProjectTemplate) => run(async () => {
    const demoDoc = template?.id === 'demo-apartment' ? createDemoApartmentDocument(displayUnit) : undefined;
    const row = await createProject(db, template?.suggestedName ?? 'Untitled plan', displayUnit, demoDoc);
    onOpen(row);
  });

  const open = (project: ProjectSummary) => run(async () => {
    const row = await loadProject(db, project.id);
    if (!row) throw new Error('Project no longer exists.');
    onOpen(row);
  });

  const rename = (project: ProjectSummary) => {
    const name = window.prompt('Project name', project.name)?.trim();
    if (!name || name === project.name) return;
    void run(async () => { await renameProject(db, project.id, name, project.persistedRevision); });
  };

  const remove = (project: ProjectSummary) => {
    if (!window.confirm(`Delete “${project.name}” and its local assets? This cannot be undone.`)) return;
    void run(async () => { await deleteProject(db, project.id); });
  };

  const toggleStar = (project: ProjectSummary) => void run(async () => {
    await updateProjectMeta(db, project.id, { starred: !project.starred });
  });

  const openFile = (file: File) => run(async () => {
    setProgress('Validating and restoring the project locally…');
    const row = await importProjectArchive(db, file);
    setProgress('Project restored as an independent local copy.');
    try { await requestPersistentStorage(); } catch { setProgress('Project restored. The browser did not grant persistent storage; keep an exported backup.'); }
    onOpen(row);
  });

  const exportBackup = (project: ProjectSummary) => run(async () => {
    setProgress(`Preparing “${project.name}” locally…`);
    const row = await loadProject(db, project.id);
    if (!row) throw new Error('Project no longer exists.');
    downloadBlob(await createProjectArchive(db, row.document), `${sanitizeDownloadName(row.name)}.floorplannito`);
    setProgress('Backup downloaded.');
  });

  const formatBytes = (bytes: number | null) => bytes === null ? 'Unavailable' : `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

  const filteredAndSorted = useMemo(() => {
    const query = search.trim().toLowerCase();
    const result = query ? projects.filter((p) => p.name.toLowerCase().includes(query)) : [...projects];
    // Starred first.
    result.sort((a, b) => {
      if (a.starred && !b.starred) return -1;
      if (!a.starred && b.starred) return 1;
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'createdAt') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    return result;
  }, [projects, search, sortBy]);

  useCommandRegistrations([
    ['project.new', { handler: () => { setShowTemplates(true); }, disabledReason: busy ? 'A project operation is already in progress.' : null }],
    ['project.openArchive', { handler: () => archiveInputRef.current?.click(), disabledReason: busy ? 'A project operation is already in progress.' : null }],
    ['help.homeTour', { handler: () => setReplayTour(true) }],
  ]);

  return (
    <main className="home-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Floor Plannito home">
          <span className="brand-mark" aria-hidden="true"><i /><i /></span>
          <span>Floor <strong>Plannito</strong></span>
        </a>
        <div className="home-header-actions">
          <CommandMenu />
          <CommandButton commandId="help.homeTour" className="top-action">Show tour</CommandButton>
          <div className="profile-chip" title="Stored only in this browser">
            <span aria-hidden="true">{displayName?.charAt(0).toUpperCase() || 'L'}</span>
            <div><strong>{displayName || 'Local profile'}</strong><small>On this device</small></div>
          </div>
        </div>
      </header>

      <section className="hero-row">
        <div>
          <div className="eyebrow">Your project library</div>
          <h1>{displayName ? `Welcome back, ${displayName}` : 'Shape a space that works.'}</h1>
          <p>Create measured floor plans in a focused workspace. Everything remains locally stored in your browser.</p>
        </div>
        <div className="hero-actions" data-tour="home-project-actions" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file && !busy) void openFile(file); }}><button type="button" className="button button--primary button--new" onClick={() => create()} disabled={busy}><span aria-hidden="true">＋</span> New project</button><CommandButton commandId="project.new" className="button button--secondary">New from template…</CommandButton><CommandButton commandId="project.openArchive" className="button button--secondary">Open project file</CommandButton><input ref={archiveInputRef} type="file" hidden tabIndex={-1} aria-label="Choose a Floor Plannito project file" accept=".floorplannito,application/vnd.floor-plannito+zip" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void openFile(file); event.currentTarget.value = ''; }} /></div>
      </section>

      {showTemplates && <div className="dialog-backdrop" role="presentation"><div ref={templateDialogRef} className="editor-dialog template-dialog" role="dialog" aria-modal="true" aria-labelledby="template-title">
        <div className="panel-heading"><h2 id="template-title">Choose a template</h2><button className="icon-button" onClick={() => setShowTemplates(false)} aria-label="Close template picker">×</button></div>
        <div className="template-grid">
          {PROJECT_TEMPLATES.map((template) => (
            <button key={template.id} className="template-card" onClick={() => { setShowTemplates(false); create(template); }} disabled={busy}>
              <strong>{template.name}</strong>
              <small>{template.description}</small>
              <span className={`template-badge template-badge--${template.category}`}>{template.category}</span>
            </button>
          ))}
        </div>
      </div></div>}

      <div data-tour="home-local-storage">
        <PrivacyNotice compact />
        <div className="storage-status" role="status"><strong>Browser storage</strong><span>{storage ? `${formatBytes(storage.usage)} used${storage.quota === null ? '' : ` of ${formatBytes(storage.quota)}`} · ${storage.persisted === true ? 'Persistent storage granted' : storage.persisted === false ? 'Persistence not guaranteed' : 'Persistence status unavailable'}` : 'Storage estimate unavailable'} · {projects.length} {projects.length === 1 ? 'plan' : 'plans'}</span></div>
      </div>

      <section className="projects-section" data-tour="home-project-backups" aria-labelledby="projects-title">
        <div className="section-heading">
          <h2 id="projects-title">Projects</h2>
          <div className="project-toolbar">
            <label className="search-label">
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search projects…" aria-label="Search projects" />
            </label>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} aria-label="Sort projects">
              <option value="updatedAt">Last updated</option>
              <option value="name">Name</option>
              <option value="createdAt">Date created</option>
            </select>
          </div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {progress && !error && <p className="import-progress" role="status">{progress}</p>}
        {loading ? <p className="empty-state">Reading this browser’s project library…</p> : filteredAndSorted.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state__drawing" aria-hidden="true"><span /><span /><span /></div>
            <h3>{search ? 'No matching projects' : 'No plans here yet'}</h3>
            <p>{search ? 'Try a different search term.' : 'Start with a blank ground floor. You can add more levels and measurements in the planner.'}</p>
            <CommandButton commandId="project.new" className="button button--secondary">{search ? 'Back to all projects' : 'Create your first project'}</CommandButton>
          </div>
        ) : (
          <div className="project-grid">
            {filteredAndSorted.map((project) => (
              <article className="project-card" key={project.id}>
                <button className="project-card__preview" onClick={() => void open(project)} disabled={busy} aria-label={`Open ${project.name}`}>
                  <span className="mini-plan" aria-hidden="true"><i /><i /><i /><i /></span>
                </button>
                <div className="project-card__body">
                  <div className="project-card__title-row">
                    <button className="project-title" onClick={() => void open(project)} disabled={busy}>{project.name}{project.starred ? ' ★' : ''}</button>
                    <button className="star-button" onClick={() => toggleStar(project)} disabled={busy} aria-label={project.starred ? 'Unstar project' : 'Star project'}>{project.starred ? '★' : '☆'}</button>
                  </div>
                  <p>Updated {formatDate(project.updatedAt)}</p>
                  <div className="card-actions">
                    <button onClick={() => rename(project)} disabled={busy}>Rename</button>
                    <button onClick={() => void run(async () => { await duplicateProject(db, project.id); })} disabled={busy}>Duplicate</button>
                    <button onClick={() => void exportBackup(project)} disabled={busy}>Export backup</button>
                    <button className="danger-link" onClick={() => remove(project)} disabled={busy}>Delete</button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <aside className="backup-warning">
        <div aria-hidden="true">!</div>
        <p><strong>Exports are your backups.</strong> Clearing site data, resetting this browser, or losing this device can remove local plans. Download a project backup after important changes.</p>
      </aside>
      {(showTour || replayTour) && <GuidedTour ariaLabel="Project library tour" steps={HOME_TOUR_STEPS} onComplete={() => { setReplayTour(false); void onTourComplete().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'The tour preference could not be saved.')); }} />}
    </main>
  );
}
