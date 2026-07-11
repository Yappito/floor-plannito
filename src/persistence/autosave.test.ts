import { describe, expect, it, vi } from 'vitest';
import { AutosaveController, type AutosaveState } from './autosave';
import { ProjectConflictError } from './database';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => { resolve = promiseResolve; reject = promiseReject; });
  return { promise, resolve, reject };
}

describe('autosave controller', () => {
  it('debounces edits and reports honest save state and revisions', async () => {
    vi.useFakeTimers();
    const states: AutosaveState[] = [];
    const save = vi.fn().mockResolvedValue(4);
    const autosave = new AutosaveController(3, {
      debounceMs: 100,
      save,
      onChange: (state) => states.push(state),
      isConflict: (error) => error instanceof ProjectConflictError,
    });

    autosave.schedule('first');
    autosave.schedule('latest');
    expect(states.at(-1)?.status).toBe('dirty');
    await vi.advanceTimersByTimeAsync(100);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('latest', 3);
    expect(states.at(-1)).toMatchObject({ status: 'saved', persistedRevision: 4 });
    vi.useRealTimers();
  });

  it('distinguishes optimistic conflicts from ordinary errors', async () => {
    const states: AutosaveState[] = [];
    const conflict = new ProjectConflictError('project', 1, 2);
    const autosave = new AutosaveController(1, {
      save: vi.fn().mockRejectedValue(conflict),
      onChange: (state) => states.push(state),
      isConflict: (error) => error instanceof ProjectConflictError,
    });
    autosave.schedule('plan');
    await autosave.flush();
    expect(states.at(-1)).toMatchObject({ status: 'conflict', error: conflict, persistedRevision: 1 });
    autosave.cancel();
  });

  it('saves a newer value scheduled while an active save succeeds, in revision order', async () => {
    const first = deferred<number>();
    const second = deferred<number>();
    const states: AutosaveState[] = [];
    const save = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    const autosave = new AutosaveController(7, {
      save,
      onChange: (state) => states.push(state),
      isConflict: () => false,
    });

    autosave.schedule('A');
    const flush = autosave.flush();
    autosave.schedule('B');
    first.resolve(8);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls).toEqual([['A', 7], ['B', 8]]);
    expect(states.some((state) => state.status === 'saved')).toBe(false);
    second.resolve(9);
    await flush;
    expect(states.at(-1)).toMatchObject({ status: 'saved', persistedRevision: 9 });
  });

  it('never replaces newer pending work when an active save fails', async () => {
    const first = deferred<number>();
    const second = deferred<number>();
    const failure = new Error('disk full');
    const states: AutosaveState[] = [];
    const save = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    const autosave = new AutosaveController(2, {
      save,
      onChange: (state) => states.push(state),
      isConflict: () => false,
    });

    autosave.schedule('A');
    const failedFlush = autosave.flush();
    autosave.schedule('B');
    first.reject(failure);
    await failedFlush;
    expect(save).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toMatchObject({ status: 'error', error: failure, persistedRevision: 2 });

    const retry = autosave.flush();
    expect(save).toHaveBeenLastCalledWith('B', 2);
    second.resolve(3);
    await retry;
    expect(states.at(-1)).toMatchObject({ status: 'saved', persistedRevision: 3 });
  });

  it('flush called during a save waits for that save and drains work scheduled afterward', async () => {
    const first = deferred<number>();
    const second = deferred<number>();
    const states: AutosaveState[] = [];
    const save = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    const autosave = new AutosaveController(10, {
      save,
      onChange: (state) => states.push(state),
      isConflict: () => false,
    });

    autosave.schedule('A');
    const firstFlush = autosave.flush();
    const leaveFlush = autosave.flush();
    autosave.schedule('B');
    first.resolve(11);
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    let leaveResolved = false;
    void leaveFlush.then(() => { leaveResolved = true; });
    await Promise.resolve();
    expect(leaveResolved).toBe(false);
    expect(states.at(-1)?.status).toBe('saving');
    second.resolve(12);
    await Promise.all([firstFlush, leaveFlush]);
    expect(states.at(-1)).toMatchObject({ status: 'saved', persistedRevision: 12 });
  });
});
