import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandProvider } from '../commands/CommandProvider';
import { FloorPlanDatabase } from '../persistence/database';
import { ProjectHome } from './ProjectHome';

afterEach(cleanup);

describe('ProjectHome archive input', () => {
  it('keeps the file input hidden and invokes it synchronously from the command', async () => {
    const db = new FloorPlanDatabase(`project-home-test-${crypto.randomUUID()}`);
    const { container, unmount } = render(
      <CommandProvider>
        <ProjectHome db={db} displayName={null} displayUnit="metric" showTour={false} onTourComplete={async () => undefined} onOpen={() => undefined} />
      </CommandProvider>,
    );
    try {
      const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
      expect(input).toHaveAttribute('hidden');
      expect(input).toHaveAttribute('tabindex', '-1');
      const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
      const button = screen.getByRole('button', { name: 'Open project file' });
      await waitFor(() => expect(button).toBeEnabled());
      fireEvent.click(button);
      expect(click).toHaveBeenCalledOnce();
    } finally {
      unmount();
      await db.delete();
      db.close();
    }
  });
});
