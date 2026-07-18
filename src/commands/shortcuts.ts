import { COMMANDS, COMMAND_BY_ID, type CommandId } from './definitions';

export const SHORTCUT_SETTINGS_VERSION = 1 as const;
export const MAX_SHORTCUTS_PER_COMMAND = 2;
export const MAX_SHORTCUT_LENGTH = 40;

export type ShortcutOverrides = Partial<Record<CommandId, readonly string[]>>;
export interface ShortcutSettings {
  version: typeof SHORTCUT_SETTINGS_VERSION;
  overrides: ShortcutOverrides;
}

export const DEFAULT_SHORTCUT_SETTINGS: ShortcutSettings = { version: SHORTCUT_SETTINGS_VERSION, overrides: {} };

const MODIFIER_ORDER = ['Mod', 'Alt', 'Shift'] as const;
const MODIFIER_KEYS = new Set(['control', 'ctrl', 'meta', 'command', 'cmd', 'alt', 'option', 'shift']);
const SHIFT_UNSTABLE_KEYS = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '-', '=', ',', '.', '/', ';', "'", '[', ']']);
const NAMED_KEYS = new Map([
  ['arrowleft', 'ArrowLeft'], ['arrowright', 'ArrowRight'], ['arrowup', 'ArrowUp'], ['arrowdown', 'ArrowDown'],
  ['delete', 'Delete'], ['backspace', 'Backspace'], ['escape', 'Escape'], ['esc', 'Escape'], ['enter', 'Enter'],
  ['home', 'Home'], ['end', 'End'], ['pageup', 'PageUp'], ['pagedown', 'PageDown'],
]);
const RESERVED_SHORTCUTS = new Set([
  'Mod+L', 'Mod+T', 'Mod+W', 'Mod+R', 'Mod+N', 'Mod+Q', 'Mod+F', 'Mod+O', 'Mod+P', 'Mod+U',
  'Mod+Shift+T', 'Mod+Shift+W', 'Mod+Shift+R', 'Mod+Shift+N', 'Mod+Shift+I', 'Mod+Shift+J', 'Mod+Shift+C', 'Mod+Shift+P', 'Mod+Shift+Delete', 'Alt+ArrowLeft', 'Alt+ArrowRight',
  'Mod+ArrowLeft', 'Mod+ArrowRight', 'Mod+[', 'Mod+]', 'Mod+Shift+[', 'Mod+Shift+]',
  'Mod+0', 'Mod+1', 'Mod+2', 'Mod+3', 'Mod+4', 'Mod+5', 'Mod+6', 'Mod+7', 'Mod+8', 'Mod+9',
  'Mod+-', 'Mod+=', 'Alt+Home', 'Alt+F4', 'F5', 'F11', 'F12',
]);

export class ShortcutValidationError extends Error {
  constructor(message: string, public readonly code: 'invalid' | 'reserved' | 'conflict' | 'bounds') {
    super(message);
    this.name = 'ShortcutValidationError';
  }
}

export class ShortcutConflictError extends ShortcutValidationError {
  constructor(public readonly chord: string, public readonly firstId: CommandId, public readonly secondId: CommandId) {
    const first = COMMAND_BY_ID.get(firstId)?.label ?? firstId;
    const second = COMMAND_BY_ID.get(secondId)?.label ?? secondId;
    super(`${chord} is already assigned to “${first}” and “${second}”.`, 'conflict');
    this.name = 'ShortcutConflictError';
  }
}

function normalizeKey(value: string): string {
  const lower = value.toLowerCase();
  const named = NAMED_KEYS.get(lower);
  if (named) return named;
  if (/^[a-z]$/i.test(value)) return value.toUpperCase();
  if (/^[0-9]$/.test(value)) return value;
  if (/^f(?:[1-9]|1[0-2])$/i.test(value)) return value.toUpperCase();
  if (value === '-' || value === '=' || value === ',' || value === '.' || value === '/' || value === ';' || value === "'" || value === '[' || value === ']') return value;
  throw new ShortcutValidationError(`“${value}” is not a supported shortcut key.`, 'invalid');
}

export function parseShortcut(value: string): { modifiers: Array<typeof MODIFIER_ORDER[number]>; key: string } {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_SHORTCUT_LENGTH) throw new ShortcutValidationError('Shortcuts must be short, non-empty single chords.', 'bounds');
  const parts = value.split('+');
  if (parts.some((part) => part.trim() === '')) throw new ShortcutValidationError('Shortcuts must contain one key.', 'invalid');
  const keyPart = parts.at(-1)!;
  const modifierParts = parts.slice(0, -1);
  if (MODIFIER_KEYS.has(keyPart.trim().toLowerCase())) throw new ShortcutValidationError('A modifier-only shortcut cannot be assigned.', 'invalid');
  const modifiers = new Set<typeof MODIFIER_ORDER[number]>();
  for (const rawModifier of modifierParts) {
    const modifier = rawModifier.trim().toLowerCase();
    const canonical = modifier === 'mod' || modifier === 'ctrl' || modifier === 'control' || modifier === 'meta' || modifier === 'command' || modifier === 'cmd'
      ? 'Mod' : modifier === 'alt' || modifier === 'option' ? 'Alt' : modifier === 'shift' ? 'Shift' : null;
    if (!canonical) throw new ShortcutValidationError(`Unknown shortcut modifier “${rawModifier}”.`, 'invalid');
    if (modifiers.has(canonical)) throw new ShortcutValidationError(`Shortcut modifier “${canonical}” is duplicated.`, 'invalid');
    modifiers.add(canonical);
  }
  if (modifiers.has('Mod') && modifiers.has('Alt')) throw new ShortcutValidationError('Ctrl/Command+Alt chords are not supported because they can alias AltGraph.', 'invalid');
  if (keyPart.trim().toLowerCase() === 'tab') throw new ShortcutValidationError('Tab is reserved for keyboard navigation.', 'reserved');
  if (keyPart.trim().toLowerCase() === 'space' || keyPart === ' ') throw new ShortcutValidationError('Space is reserved for the fixed pan gesture.', 'reserved');
  const key = normalizeKey(keyPart.trim());
  if (modifiers.has('Shift') && SHIFT_UNSTABLE_KEYS.has(key)) throw new ShortcutValidationError('Shift with digits or punctuation cannot be stored reliably across keyboard events.', 'invalid');
  return { modifiers: MODIFIER_ORDER.filter((modifier) => modifiers.has(modifier)), key };
}

export function serializeShortcut(shortcut: { modifiers: readonly (typeof MODIFIER_ORDER[number])[]; key: string }): string {
  const modifiers = MODIFIER_ORDER.filter((modifier) => shortcut.modifiers.includes(modifier));
  return [...modifiers, normalizeKey(shortcut.key)].join('+');
}

export function canonicalizeShortcut(value: string): string {
  const canonical = serializeShortcut(parseShortcut(value));
  if (RESERVED_SHORTCUTS.has(canonical)) throw new ShortcutValidationError(`${canonical} is reserved by the browser or operating system.`, 'reserved');
  return canonical;
}

export function shortcutFromKeyboardEvent(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'getModifierState'>, platform?: string): string {
  if (event.isComposing || event.key === 'Dead' || event.key === 'Process') throw new ShortcutValidationError('Composition and dead keys cannot be assigned.', 'invalid');
  if (event.key === 'Tab') throw new ShortcutValidationError('Tab is reserved for keyboard navigation.', 'reserved');
  if (event.key === ' ' || event.key === 'Spacebar' || event.key === 'Space') throw new ShortcutValidationError('Space is reserved for the fixed pan gesture.', 'reserved');
  if (event.ctrlKey && event.metaKey) throw new ShortcutValidationError('Ctrl and Command cannot be used together.', 'invalid');
  if (event.getModifierState?.('AltGraph') || (event.ctrlKey && event.altKey)) throw new ShortcutValidationError('AltGraph and Ctrl+Alt chords cannot be assigned.', 'invalid');
  if (isApplePlatform(platform) ? event.ctrlKey : event.metaKey) throw new ShortcutValidationError(`${isApplePlatform(platform) ? 'Control' : 'Command'} is not the primary shortcut modifier on this platform.`, 'invalid');
  if (MODIFIER_KEYS.has(event.key.toLowerCase())) throw new ShortcutValidationError('A modifier-only shortcut cannot be assigned.', 'invalid');
  const modifiers: Array<typeof MODIFIER_ORDER[number]> = [];
  if (isApplePlatform(platform) ? event.metaKey : event.ctrlKey) modifiers.push('Mod');
  if (event.altKey) modifiers.push('Alt');
  if (event.shiftKey) modifiers.push('Shift');
  return canonicalizeShortcut(serializeShortcut({ modifiers, key: event.key }));
}

export const DEFAULT_SHORTCUTS = Object.fromEntries(COMMANDS.map((definition) => [definition.id, [...definition.defaultShortcuts]])) as Record<CommandId, string[]>;

export function assertNoShortcutConflicts(shortcuts: Readonly<Record<CommandId, readonly string[]>>): void {
  const assigned = new Map<string, CommandId>();
  for (const definition of COMMANDS) {
    for (const value of shortcuts[definition.id]) {
      const chord = canonicalizeShortcut(value);
      if (chord !== value) throw new ShortcutValidationError(`Shortcut “${value}” must be stored canonically as “${chord}”.`, 'invalid');
      const previous = assigned.get(chord);
      if (previous) throw new ShortcutConflictError(chord, previous, definition.id);
      assigned.set(chord, definition.id);
    }
  }
}

export function effectiveShortcuts(settings: ShortcutSettings): Record<CommandId, string[]> {
  return Object.fromEntries(COMMANDS.map((definition) => [definition.id, [...(settings.overrides[definition.id] ?? definition.defaultShortcuts)]])) as Record<CommandId, string[]>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeShortcutSettings(input: unknown): ShortcutSettings {
  if (!isRecord(input) || input.version !== SHORTCUT_SETTINGS_VERSION || !isRecord(input.overrides)) throw new ShortcutValidationError('Shortcut settings have an unsupported format or version.', 'invalid');
  if (Object.keys(input).some((key) => key !== 'version' && key !== 'overrides')) throw new ShortcutValidationError('Shortcut settings contain unknown fields.', 'invalid');
  const keys = Object.keys(input.overrides);
  if (keys.length > COMMANDS.length) throw new ShortcutValidationError('Shortcut settings contain too many command entries.', 'bounds');
  const knownIds = new Set<string>(COMMANDS.map((definition) => definition.id));
  for (const id of keys) if (!knownIds.has(id)) throw new ShortcutValidationError(`Unknown command ID “${id}”.`, 'invalid');

  const overrides: ShortcutOverrides = {};
  for (const definition of COMMANDS) {
    if (!Object.prototype.hasOwnProperty.call(input.overrides, definition.id)) continue;
    const raw = input.overrides[definition.id];
    if (!Array.isArray(raw) || raw.length > MAX_SHORTCUTS_PER_COMMAND) throw new ShortcutValidationError(`${definition.label} may have at most ${MAX_SHORTCUTS_PER_COMMAND} shortcuts.`, 'bounds');
    const chords = raw.map((value) => {
      if (typeof value !== 'string') throw new ShortcutValidationError(`${definition.label} contains a non-text shortcut.`, 'invalid');
      const canonical = canonicalizeShortcut(value);
      if (canonical !== value) throw new ShortcutValidationError(`Shortcut “${value}” must be stored canonically as “${canonical}”.`, 'invalid');
      return canonical;
    });
    if (new Set(chords).size !== chords.length) throw new ShortcutValidationError(`${definition.label} contains the same shortcut more than once.`, 'conflict');
    if (chords.length !== definition.defaultShortcuts.length || chords.some((chord, index) => chord !== definition.defaultShortcuts[index])) overrides[definition.id] = chords;
  }
  const normalized = { version: SHORTCUT_SETTINGS_VERSION, overrides } as ShortcutSettings;
  assertNoShortcutConflicts(effectiveShortcuts(normalized));
  return normalized;
}

export function withCommandShortcuts(settings: ShortcutSettings, id: CommandId, shortcuts: readonly string[]): ShortcutSettings {
  const overrides = { ...settings.overrides, [id]: [...shortcuts] };
  return normalizeShortcutSettings({ version: SHORTCUT_SETTINGS_VERSION, overrides });
}

export function resetCommandShortcuts(settings: ShortcutSettings, id: CommandId): ShortcutSettings {
  const overrides = { ...settings.overrides };
  delete overrides[id];
  return normalizeShortcutSettings({ version: SHORTCUT_SETTINGS_VERSION, overrides });
}

export function isApplePlatform(platform?: string): boolean {
  const value = platform ?? (typeof navigator === 'undefined' ? '' : navigator.platform);
  return /Mac|iPhone|iPad|iPod/i.test(value);
}

export function formatShortcut(chord: string, platform?: string): string {
  const { modifiers, key } = parseShortcut(chord);
  const labels = modifiers.map((modifier) => modifier === 'Mod' ? (isApplePlatform(platform) ? '⌘' : 'Ctrl') : modifier === 'Alt' ? (isApplePlatform(platform) ? '⌥' : 'Alt') : (isApplePlatform(platform) ? '⇧' : 'Shift'));
  return isApplePlatform(platform) ? [...labels, key.replace('Arrow', '↑').replace('↑Left', '←').replace('↑Right', '→').replace('↑Up', '↑').replace('↑Down', '↓')].join('') : [...labels, key].join('+');
}

export function ariaShortcut(chord: string, platform?: string): string {
  const { modifiers, key } = parseShortcut(chord);
  const values = modifiers.map((modifier) => modifier === 'Mod' ? (isApplePlatform(platform) ? 'Meta' : 'Control') : modifier);
  return [...values, key].join('+');
}

assertNoShortcutConflicts(DEFAULT_SHORTCUTS);
