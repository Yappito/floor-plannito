import { describe, it, expect } from 'vitest';
import { getAutoBackupState, isAppOwnedBackup, subscribeAutoBackup } from './autoBackup';

describe('autoBackup', () => {
  it('detects if File System Access API is supported', () => {
    const state = getAutoBackupState();
    // jsdom does not support showDirectoryPicker
    expect(state.supported).toBe(false);
  });

  it('returns default permission state', () => {
    const state = getAutoBackupState();
    expect(state.permissionGranted).toBe(false);
    expect(state.folderName).toBeNull();
    expect(state.lastBackup).toBeNull();
    expect(state.error).toBeNull();
  });

  it('supports subscribe/unsubscribe pattern', () => {
    const calls: unknown[] = [];
    const unsub = subscribeAutoBackup((s) => { calls.push(s); });
    // getAutoBackupState returns a snapshot; subscribe fires on changes
    const state = getAutoBackupState();
    expect(state.supported).toBe(false);
    expect(typeof unsub).toBe('function');
    unsub();
  });

  describe('backup name pattern (rotation safety)', () => {
    it('matches generated backup names', () => {
      expect(isAppOwnedBackup('floor-plannito-backup-2026-07-21T12-00-00-000Z.floorplannito')).toBe(true);
      expect(isAppOwnedBackup('floor-plannito-backup-2026-01-05T08-30-15-123Z.floorplannito')).toBe(true);
    });

    it('rejects manual export names', () => {
      expect(isAppOwnedBackup('my-project-v3.floorplannito')).toBe(false);
      expect(isAppOwnedBackup('House_2026-07-21.floorplannito')).toBe(false);
      expect(isAppOwnedBackup('backup.floorplannito')).toBe(false);
    });

    it('rejects files with wrong extension or no match', () => {
      expect(isAppOwnedBackup('floor-plannito-backup-2026-07-21T12-00-00-000Z.png')).toBe(false);
      expect(isAppOwnedBackup('readme.txt')).toBe(false);
      expect(isAppOwnedBackup('')).toBe(false);
    });
  });
});
