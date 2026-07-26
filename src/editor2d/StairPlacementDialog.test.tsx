import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StairPlacementDialog } from './StairPlacementDialog';

afterEach(cleanup);

describe('StairPlacementDialog', () => {
  it('renders with default values', () => {
    render(<StairPlacementDialog displayUnit="metric" layerHeight={2.7} onSubmit={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog')).toHaveTextContent('Place stair');
    expect(screen.getByRole('combobox')).toHaveValue('straight');
  });

  it('submits valid parameters', () => {
    const onSubmit = vi.fn();
    render(<StairPlacementDialog displayUnit="metric" layerHeight={2.7} onSubmit={onSubmit} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ stairType: 'straight', width: 1, totalRise: 2.7, numRisers: 15, landingFraction: 0.5 }));
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(<StairPlacementDialog displayUnit="metric" layerHeight={2.7} onSubmit={vi.fn()} onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a live riser advisory', () => {
    render(<StairPlacementDialog displayUnit="metric" layerHeight={2.7} onSubmit={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(/Riser/)).toBeInTheDocument();
  });

  it('shows an error for invalid width', () => {
    render(<StairPlacementDialog displayUnit="metric" layerHeight={2.7} onSubmit={vi.fn()} onClose={vi.fn()} />);
    const widthInput = screen.getByRole('textbox', { name: 'Width' });
    fireEvent.change(widthInput, { target: { value: '-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});