import { describe, expect, it } from 'vitest';
import { COMMANDS, FIXED_GESTURES, TARGET_SPECIFIC_ACTIONS_ARE_DIRECT } from './definitions';
import {
  assertNoShortcutConflicts,
  canonicalizeShortcut,
  DEFAULT_SHORTCUTS,
  effectiveShortcuts,
  formatShortcut,
  normalizeShortcutSettings,
  shortcutFromKeyboardEvent,
  ShortcutConflictError,
  withCommandShortcuts,
} from './shortcuts';

describe('command definitions', () => {
  it('has unique stable IDs and an explicit default shortcut list for every command', () => {
    expect(new Set(COMMANDS.map((command) => command.id)).size).toBe(COMMANDS.length);
    const rectangleRoom = COMMANDS.find((command) => command.id === 'tool.rectangle-room');
    expect(rectangleRoom?.visibility).toEqual({ palette: true, menu: true });
    expect(rectangleRoom?.description).toContain('four measured walls');
    expect(rectangleRoom?.defaultShortcuts).toEqual([]);
    const revisionCloud = COMMANDS.find((command) => command.id === 'tool.revisionCloud');
    expect(revisionCloud?.visibility).toEqual({ palette: true, menu: true });
    expect(revisionCloud?.defaultShortcuts).toEqual([]);
    for (const id of ['tool.column', 'tool.beam', 'tool.railing', 'tool.stair', 'tool.wiring', 'tool.slab', 'tool.slabOpening', 'tool.zone', 'tool.roof', 'tool.sitePad']) {
      const structuralTool = COMMANDS.find((command) => command.id === id);
      expect(structuralTool?.visibility).toEqual({ palette: true, menu: true });
      expect(structuralTool?.defaultShortcuts).toEqual([]);
    }
    expect(COMMANDS.every((command) => Array.isArray(command.defaultShortcuts))).toBe(true);
    expect(TARGET_SPECIFIC_ACTIONS_ARE_DIRECT).toBe(true);
    expect(FIXED_GESTURES.map((gesture) => gesture.gesture)).toContain('Space + drag');
    expect(FIXED_GESTURES.map((gesture) => gesture.gesture)).toEqual(expect.arrayContaining(['Type a length', 'Tab']));
    expect(COMMANDS.find((command) => command.id === 'drawing.finish')?.description).toContain('numeric drawing input');
  });

  it('preserves the complete established default map without conflicts', () => {
    expect(() => assertNoShortcutConflicts(DEFAULT_SHORTCUTS)).not.toThrow();
    expect(Object.keys(DEFAULT_SHORTCUTS)).toEqual(COMMANDS.map((command) => command.id));
    expect(DEFAULT_SHORTCUTS).toEqual({
      'app.commandPalette': ['Mod+K'],
      'app.shortcutSettings': [],
      'app.toggleProMode': [],
      'project.new': [],
      'project.openArchive': [],
      'help.homeTour': [],
      'workspace.back': [],
      'project.save': ['Mod+S'],
      'project.export': [],
      'help.editorTour': [],
      'view.plan2d': [],
      'view.preview3d': [],
      'view.split': [],
      'edit.undo': ['Mod+Z'],
      'edit.redo': ['Mod+Shift+Z'],
      'selection.duplicate': ['Mod+D'],
      'selection.delete': ['Delete', 'Backspace'],
      'selection.alignLeft': [],
      'selection.alignRight': [],
      'selection.alignTop': [],
      'selection.alignBottom': [],
      'selection.alignCenter': [],
      'selection.alignMiddle': [],
      'selection.distributeH': [],
      'selection.distributeV': [],
      'selection.mirrorH': [],
      'selection.mirrorV': [],
      'selection.rotate90': [],
      'selection.nudge.left': ['ArrowLeft'],
      'selection.nudge.right': ['ArrowRight'],
      'selection.nudge.up': ['ArrowUp'],
      'selection.nudge.down': ['ArrowDown'],
      'selection.nudgeLarge.left': ['Shift+ArrowLeft'],
      'selection.nudgeLarge.right': ['Shift+ArrowRight'],
      'selection.nudgeLarge.up': ['Shift+ArrowUp'],
      'selection.nudgeLarge.down': ['Shift+ArrowDown'],
      'drawing.cancel': ['Escape'],
      'drawing.finish': ['Enter'],
      'tool.select': ['V'],
      'tool.wall': ['W'],
      'tool.rectangle-room': [],
      'tool.door': [],
      'tool.window': [],
      'tool.furniture': [],
      'tool.column': [],
      'tool.beam': [],
      'tool.railing': [],
      'tool.stair': [],
      'tool.slab': [],
      'tool.slabOpening': [],
      'tool.zone': [],
      'tool.roof': [],
      'tool.sitePad': [],
      'tool.wiring': [],
      'tool.revisionCloud': [],
      'tool.dimension': [],
      'tool.label': [],
      'tool.split': [],
      'tool.measure': [],
      'edit.mergeWalls': [],
      'project.importReference': [],
      'background.calibrate': [],
      'tool.guideLine': [],
      'tool.guidePoint': [],
      'tool.leader': [],
      'tool.north-arrow': [],
      'tool.scale-bar': [],
      'tool.section-mark': [],
      'tool.elevation-marker': [],
      'drafting.offset': [],
      'drafting.trim': [],
      'drafting.extend': [],
      'drafting.fillet': [],
      'drafting.chamfer': [],
      'drafting.array': [],
      'view.fit': [],
      'view.zoomIn': [],
      'view.zoomOut': [],
      'layer.add': [],
      'layer.rename': [],
      'layer.delete': [],
      'level.add': [],
      'view.3d.activeLevel': [],
      'view.3d.visibleLevels': [],
      'view.3d.autoCutaway': [],
      'view.3d.showAll': [],
      'view.3d.resetCamera': [],
      'view.3d.presetTop': [],
      'view.3d.presetFront': [],
      'view.3d.presetIsometric': [],
      'view.3d.screenshot': [],
      'view.3d.clearMeasure': [],
    });
  });
});

describe('shortcut parsing and profile overrides', () => {
  it('canonicalizes one exact chord and expands Mod for display', () => {
    expect(canonicalizeShortcut('shift+ctrl+z')).toBe('Mod+Shift+Z');
    expect(canonicalizeShortcut('Meta+K')).toBe('Mod+K');
    expect(formatShortcut('Mod+K', 'MacIntel')).toBe('⌘K');
    expect(formatShortcut('Mod+K', 'Win32')).toBe('Ctrl+K');
  });

  it('uses only the platform primary Mod key and rejects modifier aliases in events', () => {
    const event = (values: Partial<KeyboardEvent>) => ({ key: 'k', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, getModifierState: () => false, ...values }) as KeyboardEvent;
    expect(shortcutFromKeyboardEvent(event({ key: 'k', metaKey: true }), 'MacIntel')).toBe('Mod+K');
    expect(shortcutFromKeyboardEvent(event({ key: 'k', ctrlKey: true }), 'Win32')).toBe('Mod+K');
    expect(() => shortcutFromKeyboardEvent(event({ key: 'k', ctrlKey: true }), 'MacIntel')).toThrow('not the primary');
    expect(() => shortcutFromKeyboardEvent(event({ key: 'k', metaKey: true }), 'Win32')).toThrow('not the primary');
    expect(() => shortcutFromKeyboardEvent(event({ key: 'x', ctrlKey: true, altKey: true }), 'Win32')).toThrow('AltGraph');
    expect(() => shortcutFromKeyboardEvent(event({ key: 'x', ctrlKey: true, metaKey: true }), 'MacIntel')).toThrow('Ctrl and Command');
  });

  it.each(['Tab', 'Space', 'Mod+L', 'Mod+O', 'Mod+Shift+R', 'Mod+Shift+I', 'Alt+ArrowLeft', 'Alt+F4', 'F11', 'F12', 'Shift+1', 'Shift+/', 'Shift', 'Dead'])(`rejects reserved or invalid chord %s`, (chord) => {
    if (chord === 'Dead') {
      expect(() => shortcutFromKeyboardEvent({ key: 'Dead', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, getModifierState: () => false }, 'Win32')).toThrow();
    } else expect(() => canonicalizeShortcut(chord)).toThrow();
  });

  it('round-trips shifted letters and named keys from real event keys', () => {
    const event = (key: string, values: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, getModifierState: () => false, ...values }) as KeyboardEvent;
    expect(shortcutFromKeyboardEvent(event('a', { shiftKey: true }), 'Win32')).toBe('Shift+A');
    expect(shortcutFromKeyboardEvent(event('ArrowLeft', { shiftKey: true }), 'Win32')).toBe('Shift+ArrowLeft');
    expect(shortcutFromKeyboardEvent(event('z', { ctrlKey: true, shiftKey: true }), 'Win32')).toBe('Mod+Shift+Z');
    expect(() => shortcutFromKeyboardEvent(event('1', { shiftKey: true }), 'Win32')).toThrow('cannot be stored reliably');
  });

  it('bounds IDs, chord count and length', () => {
    expect(() => normalizeShortcutSettings({ version: 1, overrides: { unknown: ['X'] } })).toThrow('Unknown command ID');
    expect(() => normalizeShortcutSettings({ version: 1, overrides: { 'tool.wall': ['A', 'B', 'C'] } })).toThrow('at most 2');
    expect(() => normalizeShortcutSettings({ version: 1, overrides: { 'tool.wall': ['A'.repeat(41)] } })).toThrow('short');
  });

  it('inherits missing values, keeps explicit unbinding, and persists only differences in catalog order', () => {
    const normalized = normalizeShortcutSettings({ version: 1, overrides: { 'tool.wall': ['W'], 'tool.select': [], 'tool.door': ['B'] } });
    expect(Object.keys(normalized.overrides)).toEqual(['tool.select', 'tool.door']);
    expect(effectiveShortcuts(normalized)['tool.wall']).toEqual(['W']);
    expect(effectiveShortcuts(normalized)['tool.select']).toEqual([]);
    expect(normalizeShortcutSettings(structuredClone(normalized))).toEqual(normalized);
  });

  it('reports both command names for global conflicts and deduplicates within a command', () => {
    expect(() => withCommandShortcuts({ version: 1, overrides: {} }, 'tool.door', ['W'])).toThrow(ShortcutConflictError);
    expect(() => withCommandShortcuts({ version: 1, overrides: {} }, 'tool.wall', ['W', 'W'])).toThrow('same shortcut');
    try { withCommandShortcuts({ version: 1, overrides: {} }, 'tool.door', ['W']); }
    catch (error) { expect((error as Error).message).toContain('Wall'); expect((error as Error).message).toContain('Door'); }
  });
});
