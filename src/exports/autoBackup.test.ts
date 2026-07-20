import { describe, it, expect } from 'vitest';
import { getAutoBackupState, subscribeAutoBackup } from './autoBackup';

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
});
