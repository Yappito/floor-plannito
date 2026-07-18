import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandButton, CommandMenu, CommandProvider, useCommandRegistrations } from './CommandProvider';

afterEach(cleanup);

function RegisteredCommands({ onWall, onNudge, onSave, disabledReason = null, modal = false }: { onWall: () => void; onNudge?: () => void; onSave?: () => void; disabledReason?: string | null; modal?: boolean }) {
  useCommandRegistrations([
    ['tool.wall', { handler: onWall, disabledReason }],
    ['selection.nudge.left', { handler: onNudge ?? (() => undefined) }],
    ['project.save', { handler: onSave ?? (() => undefined) }],
  ]);
  return <><CommandButton commandId="tool.wall" /><input aria-label="Name" />{modal && <div role="dialog" aria-modal="true">Other modal</div>}</>;
}

function dispatchKey(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  window.dispatchEvent(event);
  return event;
}

function dispatchKeyOn(target: HTMLElement, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('CommandProvider keyboard dispatch', () => {
  it('uses the latest handler and exposes disabled reasons without stale closures', async () => {
    function Fixture() {
      const [count, setCount] = useState(0);
      return <><RegisteredCommands onWall={() => setCount((value) => value + 1)} /><output>{count}</output></>;
    }
    render(<CommandProvider><Fixture /></CommandProvider>);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Wall' })).toBeEnabled());
    dispatchKey('w'); dispatchKey('w');
    await waitFor(() => expect(screen.getByText('2')).toBeInTheDocument());
  });

  it('suppresses inputs and modals, honors repeat policy, and prevents only handled keys', async () => {
    const wall = vi.fn(); const nudge = vi.fn();
    const { rerender } = render(<CommandProvider><RegisteredCommands onWall={wall} onNudge={nudge} /></CommandProvider>);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Wall' })).toBeEnabled());
    const input = screen.getByRole('textbox', { name: 'Name' });
    fireEvent.keyDown(input, { key: 'w' });
    expect(wall).not.toHaveBeenCalled();

    expect(dispatchKey('w', { repeat: true }).defaultPrevented).toBe(true);
    expect(dispatchKey('ArrowLeft', { repeat: true }).defaultPrevented).toBe(true);
    expect(nudge).toHaveBeenCalledOnce();
    expect(dispatchKey('x').defaultPrevented).toBe(false);

    rerender(<CommandProvider><RegisteredCommands onWall={wall} onNudge={nudge} disabledReason="Unlock the active layer." /></CommandProvider>);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Wall' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Wall' })).toHaveAttribute('title', expect.stringContaining('Unlock the active layer.'));
    expect(dispatchKey('w').defaultPrevented).toBe(true);
    expect(wall).not.toHaveBeenCalled();

    rerender(<CommandProvider><RegisteredCommands onWall={wall} onNudge={nudge} modal /></CommandProvider>);
    await screen.findByRole('dialog');
    expect(dispatchKey('ArrowLeft').defaultPrevented).toBe(false);
    expect(nudge).toHaveBeenCalledOnce();
  });

  it('owns Mod+K and Mod+S in editable fields and prevents unavailable save handling', async () => {
    const save = vi.fn();
    render(<CommandProvider><RegisteredCommands onWall={() => undefined} onSave={save} /></CommandProvider>);
    const input = screen.getByRole('textbox', { name: 'Name' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Wall' })).toBeEnabled());

    expect(dispatchKeyOn(input, 's', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(save).toHaveBeenCalledOnce();
    expect(dispatchKeyOn(input, 'k', { ctrlKey: true }).defaultPrevented).toBe(true);
    const palette = await screen.findByRole('dialog', { name: 'Command palette' });
    fireEvent.keyDown(palette, { key: 'Escape' });
    await waitFor(() => expect(palette).not.toBeInTheDocument());

    cleanup();
    render(<CommandProvider><input aria-label="Library name" /></CommandProvider>);
    expect(dispatchKey('s', { ctrlKey: true }).defaultPrevented).toBe(true);
  });

  it('blocks command execution behind a modal while retaining app-owned browser prevention', async () => {
    const wall = vi.fn(); const nudge = vi.fn(); const save = vi.fn();
    render(<CommandProvider><RegisteredCommands onWall={wall} onNudge={nudge} onSave={save} modal /></CommandProvider>);
    await screen.findByRole('dialog');
    expect(dispatchKey('s', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(dispatchKey('w').defaultPrevented).toBe(false);
    expect(dispatchKey('ArrowLeft').defaultPrevented).toBe(false);
    expect(save).not.toHaveBeenCalled(); expect(wall).not.toHaveBeenCalled(); expect(nudge).not.toHaveBeenCalled();
  });
});

function MenuCommands({ run }: { run: (name: string) => void }) {
  useCommandRegistrations([
    ['selection.nudge.left', { handler: () => run('nudge') }],
    ['selection.delete', { handler: () => run('delete') }],
    ['drawing.cancel', { handler: () => run('cancel') }],
  ]);
  return <><CommandMenu /><button>After menu</button></>;
}

describe('commands menu', () => {
  it('uses roving navigation without dispatching editor shortcuts and restores focus on Escape', async () => {
    const user = userEvent.setup(); const run = vi.fn();
    render(<CommandProvider><MenuCommands run={run} /></CommandProvider>);
    const trigger = screen.getByRole('button', { name: 'Commands' });
    await user.click(trigger);
    const menu = await screen.findByRole('menu');
    const items = within(menu).getAllByRole('menuitem').filter((item) => !(item as HTMLButtonElement).disabled);
    await waitFor(() => expect(items[0]).toHaveFocus());

    fireEvent.keyDown(items[0], { key: 'ArrowDown' });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(items[1], { key: 'End' });
    expect(items.at(-1)).toHaveFocus();
    fireEvent.keyDown(items.at(-1)!, { key: 'Home' });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(items[0], { key: 'ArrowLeft' });
    fireEvent.keyDown(items[0], { key: 'ArrowUp' });
    expect(items.at(-1)).toHaveFocus();
    fireEvent.keyDown(items.at(-1)!, { key: 'Delete' });
    expect(run).not.toHaveBeenCalled();
    fireEvent.keyDown(items.at(-1)!, { key: 'Escape' });
    await waitFor(() => expect(menu).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    expect(run).not.toHaveBeenCalled();
  });

  it('allows Tab to leave and closes on focus departure and outside pointer input', async () => {
    const user = userEvent.setup();
    render(<CommandProvider><MenuCommands run={() => undefined} /></CommandProvider>);
    const trigger = screen.getByRole('button', { name: 'Commands' }); const after = screen.getByRole('button', { name: 'After menu' });
    await user.click(trigger);
    const menu = await screen.findByRole('menu');
    await waitFor(() => expect(within(menu).getAllByRole('menuitem')[0]).toHaveFocus());
    await user.tab();
    await waitFor(() => expect(menu).not.toBeInTheDocument());
    expect(after).toHaveFocus();

    await user.click(trigger);
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    fireEvent.mouseDown(after);
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('restores focus to the trigger after a menu command runs', async () => {
    const user = userEvent.setup(); const run = vi.fn();
    render(<CommandProvider><MenuCommands run={run} /></CommandProvider>);
    const trigger = screen.getByRole('button', { name: 'Commands' });
    await user.click(trigger);
    const menu = await screen.findByRole('menu');
    const deleteItem = within(menu).getByRole('menuitem', { name: /Delete selection/ });
    await user.click(deleteItem);
    expect(run).toHaveBeenCalledWith('delete');
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

function PaletteCommands({ run }: { run: (name: string) => void }) {
  useCommandRegistrations([
    ['project.new', { handler: () => run('new') }],
    ['project.export', { handler: () => run('export'), disabledReason: 'Nothing can be exported.' }],
  ]);
  return <button>Outside</button>;
}

describe('command palette', () => {
  it('filters, navigates, executes, traps focus, and restores focus', async () => {
    const user = userEvent.setup(); const run = vi.fn();
    render(<CommandProvider><PaletteCommands run={run} /></CommandProvider>);
    const outside = screen.getByRole('button', { name: 'Outside' }); outside.focus();
    dispatchKey('k', { ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Command palette' });
    const search = within(dialog).getByRole('combobox', { name: 'Search commands' });
    await waitFor(() => expect(search).toHaveFocus());
    await user.type(search, 'project.new');
    expect(within(dialog).getByRole('option', { name: /New project/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole('option', { name: /Export/ })).not.toBeInTheDocument();
    fireEvent.keyDown(search, { key: 'End' });
    fireEvent.keyDown(search, { key: 'Home' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(run).toHaveBeenCalledWith('new');
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    await waitFor(() => expect(outside).toHaveFocus());
  });

  it('shows named disabled reasons and closes with Escape', async () => {
    render(<CommandProvider><PaletteCommands run={() => undefined} /></CommandProvider>);
    dispatchKey('k', { ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Command palette' });
    expect(within(dialog).getByRole('option', { name: /Export Nothing can be exported/ })).toBeDisabled();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it.each([['Enter', '{Enter}'], ['Space', ' ']])('executes the Tab-focused option with %s instead of a stale active option', async (_name, key) => {
    const user = userEvent.setup(); const run = vi.fn();
    render(<CommandProvider><PaletteCommands run={run} /></CommandProvider>);
    dispatchKey('k', { ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Command palette' });
    const search = within(dialog).getByRole('combobox', { name: 'Search commands' });
    await waitFor(() => expect(search).toHaveFocus());
    expect(search).toHaveAttribute('aria-autocomplete', 'list');
    expect(search).toHaveAttribute('aria-activedescendant', 'command-palette-option-app-commandPalette');

    await user.tab(); await user.tab(); await user.tab();
    const projectOption = within(dialog).getByRole('option', { name: /New project/ });
    expect(projectOption).toHaveFocus();
    expect(projectOption).toHaveAttribute('id', 'command-palette-option-project-new');
    expect(projectOption).toHaveAttribute('aria-selected', 'true');
    expect(search).toHaveAttribute('aria-activedescendant', 'command-palette-option-project-new');
    await user.keyboard(key);
    expect(run).toHaveBeenCalledWith('new');
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });
});

describe('shortcut editor', () => {
  it('names conflicts and supports unbind, reset, reset-all, and explicit save', async () => {
    const user = userEvent.setup(); const save = vi.fn(async () => undefined);
    render(<CommandProvider onSaveShortcuts={save}><CommandButton commandId="app.shortcutSettings">Edit shortcuts</CommandButton></CommandProvider>);
    await user.click(await screen.findByRole('button', { name: 'Edit shortcuts' }));
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    const doorRow = within(dialog).getByText('tool.door', { exact: false }).closest('.shortcut-row') as HTMLElement;
    await user.click(within(doorRow).getByRole('button', { name: 'Add' }));
    fireEvent.keyDown(within(doorRow).getByRole('button', { name: 'Press shortcut…' }), { key: 'w' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Wall');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Door');

    const wallRow = within(dialog).getByText('tool.wall', { exact: false }).closest('.shortcut-row') as HTMLElement;
    await user.click(within(wallRow).getByRole('button', { name: 'Unbind' }));
    expect(within(wallRow).getByText('Unbound')).toBeInTheDocument();
    await user.click(within(wallRow).getByRole('button', { name: 'Reset' }));
    expect(within(wallRow).getByText('W')).toBeInTheDocument();
    await user.click(within(wallRow).getByRole('button', { name: 'Unbind' }));
    await user.click(within(dialog).getByRole('button', { name: 'Reset all' }));
    expect(within(wallRow).getByText('W')).toBeInTheDocument();
    await user.click(within(wallRow).getByRole('button', { name: 'Unbind' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save shortcuts' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ version: 1, overrides: { 'tool.wall': [] } }));
  });

  it('disables every editor control while Save is in flight', async () => {
    const user = userEvent.setup(); let finishSave!: () => void;
    const save = vi.fn(() => new Promise<void>((resolve) => { finishSave = resolve; }));
    render(<CommandProvider onSaveShortcuts={save}><CommandButton commandId="app.shortcutSettings">Edit shortcuts</CommandButton></CommandProvider>);
    await user.click(await screen.findByRole('button', { name: 'Edit shortcuts' }));
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await user.click(within(dialog).getByRole('button', { name: 'Save shortcuts' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(within(dialog).getByRole('button', { name: 'Saving…' })).toBeDisabled();
    for (const button of within(dialog).getAllByRole('button')) expect(button).toBeDisabled();
    finishSave();
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it('lets keyboard users cancel or leave shortcut capture', async () => {
    const user = userEvent.setup();
    render(<CommandProvider><CommandButton commandId="app.shortcutSettings">Edit shortcuts</CommandButton></CommandProvider>);
    await user.click(await screen.findByRole('button', { name: 'Edit shortcuts' }));
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    const doorRow = within(dialog).getByText('tool.door', { exact: false }).closest('.shortcut-row') as HTMLElement;
    await user.click(within(doorRow).getByRole('button', { name: 'Add' }));
    const capture = within(doorRow).getByRole('button', { name: 'Press shortcut…' });
    fireEvent.keyDown(capture, { key: 'Escape' });
    expect(within(doorRow).queryByRole('button', { name: 'Press shortcut…' })).not.toBeInTheDocument();
    expect(within(doorRow).getByRole('button', { name: 'Add' })).toBeInTheDocument();

    await user.click(within(doorRow).getByRole('button', { name: 'Add' }));
    fireEvent.keyDown(within(doorRow).getByRole('button', { name: 'Press shortcut…' }), { key: 'Tab' });
    expect(within(doorRow).queryByRole('button', { name: 'Press shortcut…' })).not.toBeInTheDocument();
    expect(within(doorRow).getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });
});

function Registration({ run }: { run: () => void }) {
  useCommandRegistrations([['tool.wall', { handler: run }]]);
  return null;
}

describe('command registration lifecycle and buttons', () => {
  it('falls back to the previous registration when a replacement unmounts', async () => {
    const user = userEvent.setup(); const fallback = vi.fn(); const replacement = vi.fn();
    function Fixture() {
      const [showReplacement, setShowReplacement] = useState(true);
      return <><Registration run={fallback} />{showReplacement && <Registration run={replacement} />}<CommandButton commandId="tool.wall" /><button onClick={() => setShowReplacement(false)}>Unmount replacement</button></>;
    }
    render(<CommandProvider><Fixture /></CommandProvider>);
    const wall = await screen.findByRole('button', { name: 'Wall' });
    await waitFor(() => expect(wall).toBeEnabled());
    await user.click(wall);
    expect(replacement).toHaveBeenCalledOnce(); expect(fallback).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Unmount replacement' }));
    await user.click(wall);
    expect(fallback).toHaveBeenCalledOnce();
  });

  it('derives accessible names for symbol-only children and preserves explicit labels', async () => {
    render(<CommandProvider><Registration run={() => undefined} /><CommandButton commandId="tool.wall">◇</CommandButton><CommandButton commandId="tool.wall" aria-label="Custom wall action">+</CommandButton></CommandProvider>);
    expect(await screen.findByRole('button', { name: 'Wall' })).toHaveTextContent('◇');
    expect(screen.getByRole('button', { name: 'Custom wall action' })).toHaveTextContent('+');
  });
});
