import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  isValidElement,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type MutableRefObject,
  type ReactNode,
} from 'react';
import { COMMANDS, COMMAND_BY_ID, FIXED_GESTURES, type CommandId } from './definitions';
import {
  ariaShortcut,
  DEFAULT_SHORTCUT_SETTINGS,
  effectiveShortcuts,
  formatShortcut,
  normalizeShortcutSettings,
  resetCommandShortcuts,
  shortcutFromKeyboardEvent,
  withCommandShortcuts,
  type ShortcutSettings,
} from './shortcuts';

export interface CommandRegistration {
  handler: () => void | Promise<void>;
  visible?: boolean;
  active?: boolean;
  disabledReason?: string | null;
}

interface RegisteredCommand {
  id: CommandId;
  registration: CommandRegistration;
}

interface CommandContextValue {
  settings: ShortcutSettings;
  shortcuts: Record<CommandId, string[]>;
  registered: RegisteredCommand[];
  register: (id: CommandId, token: symbol, registration: MutableRefObject<CommandRegistration>) => () => void;
  notify: () => void;
  execute: (id: CommandId) => boolean;
  openPalette: () => void;
  openShortcuts: () => void;
}

const CommandContext = createContext<CommandContextValue | null>(null);

function useCommandContext(): CommandContextValue {
  const context = useContext(CommandContext);
  if (!context) throw new Error('Commands must be used inside CommandProvider.');
  return context;
}

function editableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

function nativeActivationTarget(target: EventTarget | null, key: string): boolean {
  return (key === 'Enter' || key === ' ') && target instanceof HTMLElement && Boolean(target.closest('button, a[href]'));
}

function modalIsOpen(): boolean {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"], .guided-tour'));
}

function commandMenuIsOpen(): boolean {
  return Boolean(document.querySelector('[data-command-menu-open="true"]'));
}

function allowedInEditableField(id: CommandId): boolean {
  return id === 'app.commandPalette' || id === 'project.save';
}

function useFocusTrap(open: boolean, dialogRef: MutableRefObject<HTMLElement | null>, initialRef: MutableRefObject<HTMLElement | null>, close: () => void): void {
  const previousFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => initialRef.current?.focus());
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])') ?? []);
      if (!focusable.length) return;
      const first = focusable[0]; const last = focusable.at(-1)!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', keydown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', keydown);
      const target = previousFocus.current;
      requestAnimationFrame(() => !modalIsOpen() && target?.isConnected && target.focus());
    };
  }, [close, dialogRef, initialRef, open]);
}

function CommandHostController({ openPalette, openShortcuts }: { openPalette: () => void; openShortcuts: () => void }) {
  useCommandRegistrations([
    ['app.commandPalette', { handler: openPalette }],
    ['app.shortcutSettings', { handler: openShortcuts }],
  ]);
  return null;
}

export interface CommandProviderProps {
  children: ReactNode;
  shortcutSettings?: ShortcutSettings;
  onSaveShortcuts?: (settings: ShortcutSettings) => Promise<void>;
}

export function CommandProvider({ children, shortcutSettings = DEFAULT_SHORTCUT_SETTINGS, onSaveShortcuts = async () => undefined }: CommandProviderProps) {
  const [settings, setSettings] = useState(() => normalizeShortcutSettings(shortcutSettings));
  const [revision, setRevision] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const registrations = useRef(new Map<CommandId, Map<symbol, MutableRefObject<CommandRegistration>>>());

  useEffect(() => setSettings(normalizeShortcutSettings(shortcutSettings)), [shortcutSettings]);
  const shortcuts = useMemo(() => effectiveShortcuts(settings), [settings]);
  const notify = useCallback(() => setRevision((value) => value + 1), []);
  const register = useCallback((id: CommandId, token: symbol, registration: MutableRefObject<CommandRegistration>) => {
    let values = registrations.current.get(id);
    if (!values) { values = new Map(); registrations.current.set(id, values); }
    values.set(token, registration);
    notify();
    return () => {
      const current = registrations.current.get(id);
      current?.delete(token);
      if (current?.size === 0) registrations.current.delete(id);
      notify();
    };
  }, [notify]);

  const currentRegistration = useCallback((id: CommandId): CommandRegistration | null => {
    const values = registrations.current.get(id);
    return values ? [...values.values()].at(-1)?.current ?? null : null;
  }, []);

  const execute = useCallback((id: CommandId): boolean => {
    const registration = currentRegistration(id);
    if (!registration || registration.disabledReason) return false;
    setExecutionError(null);
    try {
      const result = registration.handler();
      if (result instanceof Promise) void result.catch((error: unknown) => setExecutionError(error instanceof Error ? error.message : 'The command failed.'));
      return true;
    } catch (error) {
      setExecutionError(error instanceof Error ? error.message : 'The command failed.');
      return false;
    }
  }, [currentRegistration]);

  const registered = useMemo(() => {
    void revision;
    return COMMANDS.flatMap((definition) => {
      const registration = currentRegistration(definition.id);
      return registration && registration.visible !== false ? [{ id: definition.id, registration }] : [];
    });
  }, [currentRegistration, revision]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      let chord: string;
      try { chord = shortcutFromKeyboardEvent(event); } catch { return; }
      const definition = COMMANDS.find((entry) => shortcuts[entry.id].includes(chord));
      if (!definition) return;
      if (commandMenuIsOpen()) { event.preventDefault(); return; }
      if ((editableTarget(event.target) || nativeActivationTarget(event.target, event.key)) && !allowedInEditableField(definition.id)) return;
      if (modalIsOpen()) {
        if (chord.startsWith('Mod+')) event.preventDefault();
        return;
      }
      event.preventDefault();
      const registration = currentRegistration(definition.id);
      if (!registration) return;
      if (event.repeat && definition.repeat === 'disallow') return;
      if (!registration.disabledReason) execute(definition.id);
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [currentRegistration, execute, shortcuts]);

  const saveShortcuts = useCallback(async (next: ShortcutSettings) => {
    const normalized = normalizeShortcutSettings(next);
    await onSaveShortcuts(normalized);
    setSettings(normalized);
  }, [onSaveShortcuts]);

  const value = useMemo<CommandContextValue>(() => ({
    settings, shortcuts, registered, register, notify, execute,
    openPalette: () => setPaletteOpen(true), openShortcuts: () => setShortcutsOpen(true),
  }), [execute, notify, register, registered, settings, shortcuts]);

  return <CommandContext.Provider value={value}>
    <CommandHostController openPalette={() => setPaletteOpen(true)} openShortcuts={() => setShortcutsOpen(true)} />
    {children}
    <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    <ShortcutEditor open={shortcutsOpen} settings={settings} onSave={saveShortcuts} onClose={() => setShortcutsOpen(false)} />
    {executionError && <div className="command-error" role="alert">{executionError}<button aria-label="Dismiss command error" onClick={() => setExecutionError(null)}>×</button></div>}
  </CommandContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- Hooks and components form one public command API.
export function useCommandRegistrations(entries: readonly (readonly [CommandId, CommandRegistration])[]): void {
  const context = useCommandContext();
  const register = context.register;
  const notify = context.notify;
  const refs = useRef(new Map<CommandId, MutableRefObject<CommandRegistration>>());
  for (const [id, registration] of entries) {
    const existing = refs.current.get(id);
    if (existing) existing.current = registration;
    else refs.current.set(id, { current: registration });
  }
  const ids = entries.map(([id]) => id).join('\u0000');
  const state = entries.map(([id, registration]) => `${id}:${registration.visible !== false}:${registration.active === true}:${registration.disabledReason ?? ''}`).join('\u0000');
  useEffect(() => {
    const cleanups = entries.map(([id]) => register(id, Symbol(id), refs.current.get(id)!));
    return () => cleanups.forEach((cleanup) => cleanup());
    // IDs define registration lifetime; refs always contain the latest handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [register, ids]);
  useEffect(() => notify(), [notify, state]);
}

// eslint-disable-next-line react-refresh/only-export-components -- Hooks and components form one public command API.
export function useCommand(id: CommandId) {
  const context = useCommandContext();
  const definition = COMMAND_BY_ID.get(id)!;
  const registered = context.registered.find((entry) => entry.id === id)?.registration ?? null;
  const bindings = context.shortcuts[id];
  return {
    id,
    definition,
    registration: registered,
    bindings,
    shortcutLabel: bindings.map((binding) => formatShortcut(binding)).join(' / '),
    ariaKeyShortcuts: bindings.map((binding) => ariaShortcut(binding)).join(' ') || undefined,
    execute: () => context.execute(id),
  };
}

type CommandButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { commandId: CommandId };

function accessibleText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(accessibleText).join('');
  if (!isValidElement(node)) return '';
  const props = node.props as { 'aria-hidden'?: boolean | string; children?: ReactNode };
  if (props['aria-hidden'] === true || props['aria-hidden'] === 'true') return '';
  return accessibleText(props.children);
}

export function CommandButton({ commandId, children, disabled, title, 'aria-label': ariaLabel, ...props }: CommandButtonProps) {
  const command = useCommand(commandId);
  const unavailable = !command.registration || Boolean(command.registration.disabledReason);
  const generatedTitle = `${command.definition.label}${command.shortcutLabel ? ` (${command.shortcutLabel})` : ''}${command.registration?.disabledReason ? ` — ${command.registration.disabledReason}` : ''}`;
  const generatedLabel = children !== undefined && !/[\p{L}\p{N}]/u.test(accessibleText(children)) ? command.definition.label : undefined;
  return <button {...props} disabled={disabled || unavailable} title={title ?? generatedTitle} aria-label={ariaLabel ?? generatedLabel} aria-keyshortcuts={command.ariaKeyShortcuts} onClick={() => command.execute()}>{children ?? command.definition.label}</button>;
}

export function CommandMenu({ className = '' }: { className?: string }) {
  const context = useCommandContext();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const commands = context.registered.filter(({ id }) => COMMAND_BY_ID.get(id)!.visibility.menu);
  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus());
    const outsidePointer = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) close(); };
    const focusDeparture = (event: FocusEvent) => { if (!rootRef.current?.contains(event.target as Node)) close(); };
    document.addEventListener('mousedown', outsidePointer); document.addEventListener('focusin', focusDeparture);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('mousedown', outsidePointer); document.removeEventListener('focusin', focusDeparture); };
  }, [close, open]);
  const keydown = (event: React.KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === 'Tab') {
      event.preventDefault();
      const focusable = Array.from(document.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')).filter((element) => !menuRef.current?.contains(element));
      const triggerIndex = focusable.indexOf(triggerRef.current!);
      const target = focusable[triggerIndex + (event.shiftKey ? -1 : 1)];
      close();
      (target ?? triggerRef.current)?.focus();
      return;
    }
    if (event.key === 'Escape') { event.preventDefault(); close(true); return; }
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    if (!items.length) return;
    const current = Math.max(0, items.indexOf(document.activeElement as HTMLButtonElement));
    let next: number | null = null;
    if (event.key === 'ArrowDown') next = (current + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next !== null) { event.preventDefault(); items[next].focus(); }
  };
  return <div className={`command-menu ${className}`} ref={rootRef} data-command-menu-open={open || undefined} onKeyDown={open ? keydown : undefined}>
    <button ref={triggerRef} className="top-action command-menu__trigger" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>Commands</button>
    {open && <div ref={menuRef} className="command-menu__list" role="menu">
      {commands.map(({ id, registration }) => {
        const definition = COMMAND_BY_ID.get(id)!; const bindings = context.shortcuts[id];
        return <button key={id} role="menuitem" tabIndex={-1} disabled={Boolean(registration.disabledReason)} title={registration.disabledReason ?? definition.description} onClick={() => { close(true); context.execute(id); }}><span>{definition.label}{registration.active && <small>Active</small>}</span>{bindings[0] && <kbd>{formatShortcut(bindings[0])}</kbd>}</button>;
      })}
    </div>}
  </div>;
}

function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const context = useCommandContext();
  const dialogRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const close = useCallback(() => { setQuery(''); onClose(); }, [onClose]);
  useFocusTrap(open, dialogRef, searchRef, close);
  const commands = context.registered.filter(({ id }) => COMMAND_BY_ID.get(id)!.visibility.palette);
  const needle = query.trim().toLowerCase();
  const filtered = commands.filter(({ id }) => {
    const definition = COMMAND_BY_ID.get(id)!;
    return !needle || [definition.label, definition.description, definition.category, definition.id, ...definition.keywords].join(' ').toLowerCase().includes(needle);
  });
  useEffect(() => setActiveIndex(0), [query]);
  const selectedIndex = filtered.length ? Math.min(activeIndex, filtered.length - 1) : 0;
  const activeOptionId = filtered[selectedIndex] ? `command-palette-option-${filtered[selectedIndex].id.replaceAll('.', '-')}` : undefined;
  useEffect(() => {
    if (!open || !activeOptionId) return;
    dialogRef.current?.querySelector<HTMLElement>(`#${activeOptionId}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeOptionId, open]);
  if (!open) return null;
  const run = (index: number) => {
    const selected = filtered[index];
    if (selected && context.execute(selected.id)) close();
  };
  const keydown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); setActiveIndex((value) => Math.max(0, Math.min(filtered.length - 1, value + 1))); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActiveIndex((value) => Math.max(0, value - 1)); }
    else if (event.key === 'Home') { event.preventDefault(); setActiveIndex(0); }
    else if (event.key === 'End') { event.preventDefault(); setActiveIndex(Math.max(0, filtered.length - 1)); }
    else if (event.key === 'Enter' && !(event.target instanceof HTMLElement && event.target.closest('button, a[href]'))) { event.preventDefault(); run(selectedIndex); }
  };
  return <div className="dialog-backdrop command-palette-backdrop" role="presentation">
    <section ref={dialogRef} className="command-palette" role="dialog" aria-modal="true" aria-labelledby="command-palette-title" onKeyDown={keydown}>
      <div className="command-palette__heading"><div><div className="eyebrow">Available actions</div><h2 id="command-palette-title">Command palette</h2></div><button aria-label="Close command palette" onClick={close}>×</button></div>
      <input ref={searchRef} aria-label="Search commands" role="combobox" aria-controls="command-palette-results" aria-expanded="true" aria-autocomplete="list" aria-activedescendant={activeOptionId} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search commands…" />
      <div id="command-palette-results" className="command-palette__results" role="listbox">
        {filtered.map(({ id, registration }, index) => { const definition = COMMAND_BY_ID.get(id)!; const optionId = `command-palette-option-${id.replaceAll('.', '-')}`; return <button id={optionId} key={id} role="option" aria-selected={index === selectedIndex} className={index === selectedIndex ? 'is-active' : ''} disabled={Boolean(registration.disabledReason)} onFocus={() => setActiveIndex(index)} onMouseMove={() => setActiveIndex(index)} onClick={() => run(index)}><span><strong>{definition.label}</strong><small>{registration.disabledReason ?? `${definition.category} · ${definition.description}`}</small></span>{context.shortcuts[id][0] && <kbd>{formatShortcut(context.shortcuts[id][0])}</kbd>}</button>; })}
        {!filtered.length && <p>No matching commands.</p>}
      </div>
    </section>
  </div>;
}

function ShortcutEditor({ open, settings, onSave, onClose }: { open: boolean; settings: ShortcutSettings; onSave: (settings: ShortcutSettings) => Promise<void>; onClose: () => void }) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const captureRef = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState(settings);
  const [capture, setCapture] = useState<CommandId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(saving);
  savingRef.current = saving;
  const close = useCallback(() => { if (!savingRef.current) { setCapture(null); setError(null); onClose(); } }, [onClose]);
  useFocusTrap(open, dialogRef, closeRef, close);
  useEffect(() => { if (open) { setDraft(settings); setCapture(null); setError(null); } }, [open, settings]);
  useEffect(() => { if (capture) captureRef.current?.focus(); }, [capture]);
  if (!open) return null;
  const effective = effectiveShortcuts(draft);
  const update = (operation: () => ShortcutSettings) => {
    if (saving) return;
    try { setDraft(operation()); setError(null); } catch (cause) { setError(cause instanceof Error ? cause.message : 'The shortcut could not be assigned.'); }
  };
  const captureKey = (id: CommandId, event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setCapture(null); setError(null); return; }
    if (event.key === 'Tab') { setCapture(null); setError(null); return; }
    event.preventDefault(); event.stopPropagation();
    if (saving) return;
    try {
      const chord = shortcutFromKeyboardEvent(event.nativeEvent);
      update(() => withCommandShortcuts(draft, id, [...effective[id], chord]));
      setCapture(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The shortcut could not be assigned.'); }
  };
  const save = async () => {
    setSaving(true); setError(null);
    try { await onSave(draft); setSaving(false); onClose(); }
    catch (cause) { setSaving(false); setError(cause instanceof Error ? cause.message : 'Shortcut settings could not be saved.'); }
  };
  return <div className="dialog-backdrop" role="presentation">
    <section ref={dialogRef} className="shortcut-editor" role="dialog" aria-modal="true" aria-labelledby="shortcut-editor-title">
      <div className="shortcut-editor__heading"><div><div className="eyebrow">Local profile</div><h2 id="shortcut-editor-title">Keyboard shortcuts</h2><p>Up to two exact chords per command. Changes stay in this browser after Save.</p></div><button ref={closeRef} aria-label="Close keyboard shortcuts" disabled={saving} onClick={close}>×</button></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="shortcut-editor__commands">
        {COMMANDS.map((definition) => <div className="shortcut-row" key={definition.id}>
          <div><strong>{definition.label}</strong><small>{definition.category} · {definition.id}</small></div>
          <div className="shortcut-row__bindings">
            {effective[definition.id].map((chord) => <span key={chord}><kbd>{formatShortcut(chord)}</kbd><button disabled={saving} aria-label={`Remove ${formatShortcut(chord)} from ${definition.label}`} onClick={() => update(() => withCommandShortcuts(draft, definition.id, effective[definition.id].filter((value) => value !== chord)))}>×</button></span>)}
            {!effective[definition.id].length && <em>Unbound</em>}
          </div>
          <div className="shortcut-row__actions">
            {capture === definition.id ? <button ref={captureRef} className="is-capturing" disabled={saving} onKeyDown={(event) => captureKey(definition.id, event)} onClick={() => setCapture(null)}>Press shortcut…</button> : <button disabled={saving || effective[definition.id].length >= 2} onClick={() => { setCapture(definition.id); setError(null); }}>Add</button>}
            <button disabled={saving} onClick={() => update(() => withCommandShortcuts(draft, definition.id, []))}>Unbind</button>
            <button disabled={saving || !Object.prototype.hasOwnProperty.call(draft.overrides, definition.id)} onClick={() => update(() => resetCommandShortcuts(draft, definition.id))}>Reset</button>
          </div>
          <small className="shortcut-row__default">Default: {definition.defaultShortcuts.length ? definition.defaultShortcuts.map((chord) => formatShortcut(chord)).join(' / ') : 'Unbound'}</small>
        </div>)}
      </div>
      <section className="fixed-gestures" aria-labelledby="fixed-gestures-title"><h3 id="fixed-gestures-title">Fixed gestures</h3>{FIXED_GESTURES.map((gesture) => <div key={gesture.gesture}><kbd>{gesture.gesture}</kbd><span><strong>{gesture.label}</strong><small>{gesture.description}</small></span></div>)}</section>
      <div className="dialog-actions"><button className="button button--secondary" disabled={saving} onClick={() => { setDraft(DEFAULT_SHORTCUT_SETTINGS); setCapture(null); setError(null); }}>Reset all</button><button className="button button--secondary" disabled={saving} onClick={close}>Cancel</button><button className="button button--primary" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save shortcuts'}</button></div>
    </section>
  </div>;
}
