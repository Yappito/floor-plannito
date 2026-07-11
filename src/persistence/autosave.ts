export type AutosaveStatus = 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';

export interface AutosaveState {
  status: AutosaveStatus;
  error: unknown | null;
  persistedRevision: number;
}

interface PendingSave<T> {
  value: T;
  sequence: number;
}

export interface AutosaveOptions<T> {
  debounceMs?: number;
  save: (value: T, expectedRevision: number) => Promise<number>;
  onChange: (state: AutosaveState) => void;
  isConflict: (error: unknown) => boolean;
}

export class AutosaveController<T> {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: PendingSave<T> | null = null;
  private activeSave: Promise<boolean> | null = null;
  private sequence = 0;
  private cancelledThrough = 0;
  private revision: number;
  private readonly debounceMs: number;

  constructor(initialRevision: number, private readonly options: AutosaveOptions<T>) {
    this.revision = initialRevision;
    this.debounceMs = options.debounceMs ?? 600;
  }

  schedule(value: T): void {
    this.pending = { value, sequence: ++this.sequence };
    this.options.onChange({ status: 'dirty', error: null, persistedRevision: this.revision });
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.debounceMs);
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    while (true) {
      if (this.activeSave) {
        const activeSave = this.activeSave;
        const succeeded = await activeSave;
        if (this.activeSave === activeSave) this.activeSave = null;
        if (!succeeded) return;
        continue;
      }
      if (!this.pending) return;
      const pending = this.pending;
      this.pending = null;
      const activeSave = this.savePending(pending);
      this.activeSave = activeSave;
      const succeeded = await activeSave;
      if (this.activeSave === activeSave) this.activeSave = null;
      if (!succeeded) return;
    }
  }

  private async savePending(pending: PendingSave<T>): Promise<boolean> {
    this.options.onChange({ status: 'saving', error: null, persistedRevision: this.revision });
    try {
      this.revision = await this.options.save(pending.value, this.revision);
      this.options.onChange({ status: this.pending ? 'dirty' : 'saved', error: null, persistedRevision: this.revision });
      return true;
    } catch (error) {
      if (!this.pending && pending.sequence > this.cancelledThrough) this.pending = pending;
      this.options.onChange({
        status: this.options.isConflict(error) ? 'conflict' : 'error',
        error,
        persistedRevision: this.revision,
      });
      return false;
    }
  }

  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
    this.cancelledThrough = this.sequence;
  }
}
