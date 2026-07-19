import { useId, useState, type FormEvent } from 'react';
import type { DisplayUnit } from '../domain/model';
import { useFocusTrap } from './useFocusTrap';

interface OnboardingDialogProps {
  onComplete: (profile: { displayName: string | null; displayUnit: DisplayUnit }) => Promise<void>;
}

export function OnboardingDialog({ onComplete }: OnboardingDialogProps) {
  const dialogRef = useFocusTrap<HTMLElement>(true);
  const titleId = useId();
  const descriptionId = useId();
  const [name, setName] = useState('');
  const [displayUnit, setDisplayUnit] = useState<DisplayUnit>('metric');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onComplete({ displayName: name.trim() || null, displayUnit });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your local profile.');
      setSubmitting(false);
    }
  };

  return (
    <div className="dialog-backdrop">
      <section ref={dialogRef} className="onboarding" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}>
        <div className="eyebrow">Welcome to your drafting room</div>
        <h1 id={titleId}>Set up a local profile</h1>
        <p id={descriptionId} className="onboarding__lead">
          This is not sign-in. There is no account or password—your optional name is only used in this browser.
        </p>

        <div className="local-facts">
          <div><span aria-hidden="true">01</span><p>Plans and assets stay in this browser on this device.</p></div>
          <div><span aria-hidden="true">02</span><p>Clearing browser site data can permanently delete your work.</p></div>
          <div><span aria-hidden="true">03</span><p>Project export is your backup and transfer method.</p></div>
        </div>

        <form onSubmit={submit}>
          <label htmlFor="local-name">Display name <span>(optional)</span></label>
          <input id="local-name" value={name} maxLength={80} autoFocus onChange={(event) => setName(event.target.value)} placeholder="e.g. Alex" />

          <fieldset>
            <legend>Preferred measurements</legend>
            <label className="radio-card">
              <input type="radio" name="units" checked={displayUnit === 'metric'} onChange={() => setDisplayUnit('metric')} />
              <span><strong>Metric</strong><small>metres, centimetres</small></span>
            </label>
            <label className="radio-card">
              <input type="radio" name="units" checked={displayUnit === 'imperial'} onChange={() => setDisplayUnit('imperial')} />
              <span><strong>Imperial</strong><small>feet, inches</small></span>
            </label>
          </fieldset>

          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button--primary button--wide" disabled={submitting} type="submit">
            {submitting ? 'Preparing your workspace…' : 'Enter local workspace'}
          </button>
        </form>
      </section>
    </div>
  );
}
