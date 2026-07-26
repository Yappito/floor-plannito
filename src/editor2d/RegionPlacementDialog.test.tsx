import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RegionPlacementDialog, type RegionPlacementParameters } from './RegionPlacementDialog';

afterEach(cleanup);

function renderDialog(
  tool: RegionPlacementParameters['kind'],
  options: { displayUnit?: 'metric' | 'imperial'; defaultName?: string; defaultColor?: string } = {},
) {
  const onSubmit = vi.fn();
  const onClose = vi.fn();
  render(<RegionPlacementDialog
    tool={tool}
    displayUnit={options.displayUnit ?? 'metric'}
    defaultName={options.defaultName}
    defaultColor={options.defaultColor}
    onSubmit={onSubmit}
    onClose={onClose}
  />);
  return { dialog: screen.getByRole('dialog'), onSubmit, onClose };
}

describe('region placement parameters', () => {
  it('shows the slab defaults', () => {
    const { dialog } = renderDialog('slab');
    expect(within(dialog).getByRole('textbox', { name: 'Thickness' })).toHaveValue('0.2 m');
    expect(within(dialog).getByRole('textbox', { name: 'Elevation' })).toHaveValue('0 m');
  });

  it('shows the supplied zone defaults', () => {
    const { dialog } = renderDialog('zone', { defaultName: 'Zone 4', defaultColor: '#507da0' });
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Zone 4');
    expect(within(dialog).getByRole('textbox', { name: 'Color' })).toHaveValue('#507da0');
  });

  it('shows every roof default with a layer-relative zero elevation', () => {
    const { dialog } = renderDialog('roof');
    expect(within(dialog).getByRole('combobox', { name: 'Type' })).toHaveValue('flat');
    expect(within(dialog).getByRole('textbox', { name: 'Pitch (degrees)' })).toHaveValue('0');
    expect(within(dialog).getByRole('textbox', { name: 'Overhang' })).toHaveValue('0.3 m');
    expect(within(dialog).getByRole('textbox', { name: 'Fascia depth' })).toHaveValue('0.15 m');
    expect(within(dialog).getByRole('textbox', { name: 'Elevation' })).toHaveValue('0 m');
    expect(within(dialog).getByRole('textbox', { name: 'Thickness' })).toHaveValue('0.2 m');
    expect(within(dialog).getByRole('textbox', { name: 'Ridge direction (degrees)' })).toHaveValue('0');
  });

  it('shows the supplied site-pad name and zero elevation', () => {
    const { dialog } = renderDialog('site-pad', { defaultName: 'Pad 3' });
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Pad 3');
    expect(within(dialog).getByRole('textbox', { name: 'Elevation' })).toHaveValue('0 m');
  });

  it('parses plain signed imperial elevation and explicit imperial thickness', () => {
    const { dialog, onSubmit } = renderDialog('slab', { displayUnit: 'imperial' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Thickness' }), { target: { value: '8 in' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Elevation' }), { target: { value: '-2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));

    expect(onSubmit).toHaveBeenCalledWith({ kind: 'slab', thickness: 0.2032, elevation: -0.6096 });
  });

  it('normalizes bounded roof fields and converts its ridge direction to radians', () => {
    const { dialog, onSubmit } = renderDialog('roof');
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Type' }), { target: { value: 'gable' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Pitch (degrees)' }), { target: { value: '35' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Overhang' }), { target: { value: '0' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Fascia depth' }), { target: { value: '0.25' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Elevation' }), { target: { value: '-0.5' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Thickness' }), { target: { value: '0.3' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Ridge direction (degrees)' }), { target: { value: '90' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));

    expect(onSubmit).toHaveBeenCalledWith({
      kind: 'roof', roofType: 'gable', pitch: 35, overhang: 0, fasciaDepth: 0.25,
      elevation: -0.5, thickness: 0.3, ridgeDirection: Math.PI / 2,
    });
  });

  it('accepts a zero fascia depth permitted by the roof schema', () => {
    const { dialog, onSubmit } = renderDialog('roof');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Fascia depth' }), { target: { value: '0' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ fasciaDepth: 0 }));
  });

  it.each([
    ['slab thickness', 'slab' as const, 'Thickness', '0', 'greater than zero'],
    ['zone name', 'zone' as const, 'Name', ' ', 'between 1 and 80'],
    ['zone color', 'zone' as const, 'Color', 'blue', '#rrggbb'],
    ['roof pitch', 'roof' as const, 'Pitch (degrees)', '90', 'from 0 to 89'],
    ['roof overhang', 'roof' as const, 'Overhang', '-0.1', 'zero or greater'],
    ['site-pad name length', 'site-pad' as const, 'Name', 'x'.repeat(81), 'between 1 and 80'],
  ])('rejects an out-of-range %s without submitting', (_caseName, tool, field, value, error) => {
    const { dialog, onSubmit } = renderDialog(tool, { defaultName: tool === 'zone' ? 'Zone 1' : tool === 'site-pad' ? 'Pad 1' : undefined });
    fireEvent.change(within(dialog).getByRole('textbox', { name: field }), { target: { value } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));

    expect(within(dialog).getByRole('alert')).toHaveTextContent(error);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('closes on Escape without submitting parameters', () => {
    const { dialog, onSubmit, onClose } = renderDialog('site-pad', { defaultName: 'Pad 1' });
    fireEvent.keyDown(within(dialog).getByRole('textbox', { name: 'Name' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
