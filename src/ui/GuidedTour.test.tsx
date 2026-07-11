import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GuidedTour } from './GuidedTour';

const steps = [
  { dataTour: 'first', title: 'First target', body: 'First explanation.' },
  { dataTour: 'missing', title: 'Missing target', body: 'This is skipped.' },
  { dataTour: 'last', title: 'Last target', body: 'Last explanation.' },
];

afterEach(cleanup);

describe('GuidedTour', () => {
  it('navigates around missing targets, focuses controls, and cleans highlights', async () => {
    const complete = vi.fn();
    const { unmount } = render(<><button data-tour="first">One</button><button data-tour="last">Two</button><GuidedTour ariaLabel="Library tour" steps={steps} onComplete={complete} /></>);
    const first = screen.getByRole('button', { name: 'One' });
    await waitFor(() => expect(first).toHaveClass('guided-tour-target'));
    expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Last target' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Missing target' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'First target' })).toBeVisible();
    unmount();
    expect(first).not.toHaveClass('guided-tour-target');
  });

  it('skips with Escape and removes the temporary target class', async () => {
    const complete = vi.fn();
    const { unmount } = render(<><button data-tour="first">One</button><GuidedTour ariaLabel="Library tour" steps={[steps[0]]} onComplete={complete} /></>);
    const target = screen.getByRole('button', { name: 'One' });
    await waitFor(() => expect(target).toHaveClass('guided-tour-target'));
    await userEvent.keyboard('{Escape}');
    expect(complete).toHaveBeenCalledOnce();
    expect(target).not.toHaveClass('guided-tour-target');
    unmount();
  });
});
