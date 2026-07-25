import { describe, it, expect, vi, beforeEach } from 'vitest';

beforeEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

/** Import the module fresh (clears module-level state via resetModules). */
async function freshModule() {
  return import('./registerSw');
}

describe('registerSw', () => {
  it('reports unsupported when serviceWorker is absent', async () => {
    const nav: Record<string, unknown> = navigator as never;
    delete nav.serviceWorker;

    const mod = await freshModule();
    const onUpdate = vi.fn();
    const unsub = mod.registerSw(onUpdate);
    expect(onUpdate).toHaveBeenCalledWith({ kind: 'unsupported' });
    unsub();
  });

  it('returns a noop unsubscribe when unsupported', async () => {
    const nav: Record<string, unknown> = navigator as never;
    delete nav.serviceWorker;

    const mod = await freshModule();
    const unsub = mod.registerSw(vi.fn());
    expect(typeof unsub).toBe('function');
    expect(() => unsub()).not.toThrow();
  });

  it('reports registering then active when SW is already controlling', async () => {
    const reg = {
      scope: '/',
      active: {} as ServiceWorker,
      waiting: null,
      installing: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as ServiceWorkerRegistration;

    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        register: vi.fn().mockResolvedValue(reg),
        controller: {} as ServiceWorker,
        addEventListener: vi.fn(),
      },
      configurable: true,
    });

    const mod = await freshModule();
    const onUpdate = vi.fn();
    mod.registerSw(onUpdate);

    expect(onUpdate).toHaveBeenCalledWith({ kind: 'registering' });

    await new Promise((r) => setTimeout(r, 10));

    expect(onUpdate).toHaveBeenCalledWith({ kind: 'active' });
  });

  it('reports error when registration fails', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        register: vi.fn().mockRejectedValue(new Error('net err')),
        controller: null,
        addEventListener: vi.fn(),
      },
      configurable: true,
    });

    const mod = await freshModule();
    const onUpdate = vi.fn();
    mod.registerSw(onUpdate);

    expect(onUpdate).toHaveBeenCalledWith({ kind: 'registering' });

    await new Promise((r) => setTimeout(r, 10));

    expect(onUpdate).toHaveBeenCalledWith({ kind: 'error', message: 'net err' });
  });

  it('reports update-available when new SW installs behind existing', async () => {
    const reg = {
      scope: '/',
      active: {} as ServiceWorker,
      waiting: null,
      installing: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        register: vi.fn().mockResolvedValue(reg),
        controller: {} as ServiceWorker,
        addEventListener: vi.fn(),
      },
      configurable: true,
    });

    const mod = await freshModule();
    const onUpdate = vi.fn();
    mod.registerSw(onUpdate);

    await new Promise((r) => setTimeout(r, 10));

    // Find the 'updatefound' handler
    const addEventListenerSpy = reg.addEventListener as ReturnType<typeof vi.fn>;
    const updatefoundArgs = addEventListenerSpy.mock.calls.find(
      (c: unknown[]) => (c as string[])[0] === 'updatefound'
    ) as [string, () => void] | undefined;
    expect(updatefoundArgs).toBeDefined();
    const updatefoundHandler = updatefoundArgs![1];

    // Create an installing worker
    const installingAddEventListener = vi.fn();
    const installingWorker = {
      state: 'installed',
      addEventListener: installingAddEventListener,
    } as unknown as ServiceWorker;

    // Inject the installing worker and trigger updatefound
    Object.defineProperty(reg, 'installing', { value: installingWorker, configurable: true });
    updatefoundHandler();

    // Now the installing worker should have a statechange listener
    const installingSpy = installingAddEventListener as ReturnType<typeof vi.fn>;
    const statechangeArgs = installingSpy.mock.calls.find(
      (c: unknown[]) => (c as string[])[0] === 'statechange'
    ) as [string, () => void] | undefined;
    expect(statechangeArgs).toBeDefined();
    statechangeArgs![1]();

    // With a controller (existing SW active), installed state should trigger update-available
    expect(onUpdate).toHaveBeenCalledWith({ kind: 'update-available' });
  });
});

describe('applyUpdate', () => {
  it('does nothing when no registration is stored', async () => {
    const nav: Record<string, unknown> = navigator as never;
    delete nav.serviceWorker;

    const mod = await freshModule();
    expect(() => mod.applyUpdate()).not.toThrow();
  });
});

describe('getRegistration', () => {
  it('returns null before any registration', async () => {
    const nav: Record<string, unknown> = navigator as never;
    delete nav.serviceWorker;

    const mod = await freshModule();
    expect(mod.getRegistration()).toBeNull();
  });
});
