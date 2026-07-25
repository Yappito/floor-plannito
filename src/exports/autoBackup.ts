export interface AutoBackupState {
  supported: boolean;
  permissionGranted: boolean;
  folderName: string | null;
  lastBackup: string | null;
  error: string | null;
}

export interface AutoBackupStatus {
  writing: boolean;
  lastResult: 'success' | 'error' | null;
}

// Name pattern for application-owned backups (ISO timestamp, no suffix conflict with manual exports).
const BACKUP_NAME_PATTERN = /^floor-plannito-backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.floorplannito$/;

/** Check if a file name matches the application-owned backup naming grammar. */
export function isAppOwnedBackup(name: string): boolean {
  return BACKUP_NAME_PATTERN.test(name);
}

// The File System Access API is experimental; default DOM lib types don't include
// queryPermission, values(), getFileHandle, createWritable, or removeEntry.
// We define a local interface for the subset we use.
interface BackupHandle {
  name: string;
  queryPermission(descriptor: { mode: 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle(name: string, options: { create: boolean }): Promise<BackupFileHandle>;
  values(): AsyncIterableIterator<{ kind: string; name: string }>;
  removeEntry(name: string): Promise<void>;
}
interface BackupFileHandle {
  createWritable(): Promise<BackupWritable>;
}
interface BackupWritable {
  write(data: Blob | Uint8Array | string): Promise<void>;
  close(): Promise<void>;
}

let folderHandle: BackupHandle | null = null;
let _state: AutoBackupState = {
  supported: typeof window !== 'undefined' && 'showDirectoryPicker' in window,
  permissionGranted: false,
  folderName: null,
  lastBackup: null,
  error: null,
};
const listeners = new Set<(state: AutoBackupState) => void>();

function notify(): void {
  const s = { ..._state };
  for (const listener of listeners) {
    try { listener(s); } catch { /* ignore */ }
  }
}

export function getAutoBackupState(): AutoBackupState {
  return { ..._state };
}

export function subscribeAutoBackup(listener: (state: AutoBackupState) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function requestBackupFolder(): Promise<void> {
  if (!('showDirectoryPicker' in window)) {
    _state = { ..._state, error: 'Auto-backup requires Chrome 86+ or Edge 86+' };
    notify();
    return;
  }
  try {
    const handle = await (window as unknown as { showDirectoryPicker(): Promise<BackupHandle> }).showDirectoryPicker();
    folderHandle = handle;
    _state = { ..._state, permissionGranted: true, folderName: handle.name, error: null };
    notify();
  } catch (err) {
    if ((err as DOMException).name === 'AbortError') return;
    _state = { ..._state, error: `Failed to select folder: ${(err as Error).message}` };
    notify();
  }
}

/** Set an externally-detected error in the auto-backup state (e.g. archive creation failure). */
export function setAutoBackupError(message: string): void {
  _state = { ..._state, error: message };
  notify();
}

export function revokeBackupFolder(): void {
  folderHandle = null;
  _state = { ..._state, permissionGranted: false, folderName: null, error: null };
  notify();
}

export async function writeBackup(archiveBlob: Blob, maxBackups = 10): Promise<void> {
  if (!folderHandle) {
    _state = { ..._state, error: 'No backup folder selected' };
    notify();
    return;
  }

  try {
    const h = folderHandle;

    // Verify permission still exists
    const permissionStatus = await h.queryPermission({ mode: 'readwrite' });
    if (permissionStatus !== 'granted') {
      folderHandle = null;
      _state = { ..._state, permissionGranted: false, error: 'Folder permission revoked. Please re-select the backup folder.' };
      notify();
      return;
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `floor-plannito-backup-${timestamp}.floorplannito`;

    // Create the backup file
    const fileHandle = await h.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(archiveBlob);
    await writable.close();

    // Rotate: keep only the last N application-owned backups.
    // Only delete files matching the generated backup name grammar so that
    // manual exports, legacy files, and unknown files are never removed.
    const entries: { name: string }[] = [];
    for await (const entry of h.values()) {
      if (entry.kind === 'file' && isAppOwnedBackup(entry.name)) {
        entries.push({ name: entry.name });
      }
    }

    // Sort by name (which includes timestamp) and remove oldest
    entries.sort((a, b) => a.name.localeCompare(b.name));
    while (entries.length > maxBackups) {
      const oldest = entries.shift()!;
      await h.removeEntry(oldest.name);
    }

    _state = { ..._state, lastBackup: new Date().toISOString(), error: null };
    notify();
  } catch (err) {
    if ((err as DOMException).name === 'InvalidStateError' || (err as DOMException).name === 'NotAllowedError') {
      folderHandle = null;
      _state = { ..._state, permissionGranted: false, error: 'Folder permission revoked. Please re-select the backup folder.' };
      notify();
      return;
    }
    _state = { ..._state, error: `Backup failed: ${(err as Error).message}` };
    notify();
  }
}
