import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { OnboardingDialog } from './OnboardingDialog';

describe('local onboarding', () => {
  it('states the local-only contract and records optional preferences', async () => {
    const complete = vi.fn().mockResolvedValue(undefined);
    render(<OnboardingDialog onComplete={complete} />);
    expect(screen.getByRole('dialog')).toHaveTextContent('There is no account or password');
    expect(screen.getByRole('dialog')).toHaveTextContent('Clearing browser site data can permanently delete your work');
    expect(screen.getByRole('dialog')).toHaveTextContent('Project export is your backup and transfer method');
    await userEvent.type(screen.getByLabelText(/Display name/), 'Ari');
    await userEvent.click(screen.getByLabelText(/Imperial/));
    await userEvent.click(screen.getByRole('button', { name: 'Enter local workspace' }));
    expect(complete).toHaveBeenCalledWith({ displayName: 'Ari', displayUnit: 'imperial' });
  });
});
