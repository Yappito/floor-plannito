import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { DisplayUnit, StairType } from '../domain/model';
import { formatLength, parseLength } from '../geometry/units';
import { useFocusTrap } from '../ui/useFocusTrap';

export const MAX_STAIR_PARAMETER_LENGTH = 64;

export type StairPlacementParameters = {
  stairType: StairType;
  width: number;
  totalRise: number;
  numRisers: number;
  landingFraction: number;
};

interface StairPlacementDialogProps {
  displayUnit: DisplayUnit;
  layerHeight: number;
  onSubmit: (parameters: StairPlacementParameters) => void;
  onClose: () => void;
}

export function StairPlacementDialog({ displayUnit, layerHeight, onSubmit, onClose }: StairPlacementDialogProps) {
  const dialogRef = useFocusTrap<HTMLFormElement>(true);
  const [stairType, setStairType] = useState<StairType>('straight');
  const [values, setValues] = useState(() => ({
    width: formatLength(1.0, displayUnit),
    totalRise: formatLength(layerHeight, displayUnit),
    numRisers: '15',
    landingFraction: '0.5',
  }));
  const [error, setError] = useState<string | null>(null);
  const update = (name: keyof typeof values, value: string) => setValues((current) => ({ ...current, [name]: value }));

  const length = (name: 'width' | 'totalRise', label: string): number => {
    const parsed = parseLength(values[name], displayUnit);
    if (parsed === null || !Number.isFinite(parsed) || parsed <= 0) {
      throw new Error(`${label} must be greater than zero.`);
    }
    return parsed;
  };

  const integer = (name: 'numRisers', label: string, min: number, max: number): number => {
    const parsed = Number(values[name]);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < min || parsed > max) {
      throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
    }
    return parsed;
  };

  const fraction = (name: 'landingFraction', label: string): number => {
    const parsed = Number(values[name]);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
      throw new Error(`${label} must be between 0 and 1.`);
    }
    return parsed;
  };

  // Live riser advisory (computable before placement because totalRise and numRisers are known).
  const parsedRiserTotal = parseLength(values.totalRise, displayUnit);
  const parsedNumRisers = Number(values.numRisers);
  const riserMm = parsedRiserTotal !== null && parsedRiserTotal > 0 && Number.isInteger(parsedNumRisers) && parsedNumRisers > 0
    ? (parsedRiserTotal / parsedNumRisers) * 1000
    : null;
  const riserAdvisory = riserMm !== null && Number.isFinite(riserMm)
    ? riserMm >= 100 && riserMm <= 200
      ? `Riser ${riserMm.toFixed(0)} mm — within typical range (100–200 mm).`
      : `Riser ${riserMm.toFixed(0)} mm — outside typical range (100–200 mm).`
    : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      onSubmit({
        stairType,
        width: length('width', 'Width'),
        totalRise: length('totalRise', 'Total rise'),
        numRisers: integer('numRisers', 'Number of risers', 1, 200),
        landingFraction: fraction('landingFraction', 'Landing fraction'),
      });
    } catch (validationError) {
      setError(validationError instanceof Error ? validationError.message : 'Stair parameters are invalid.');
    }
  };

  const keyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  const lengthField = (field: 'width' | 'totalRise', label: string, autoFocus = false) => <label>{label}<input
    autoFocus={autoFocus}
    required
    maxLength={MAX_STAIR_PARAMETER_LENGTH}
    inputMode="decimal"
    value={values[field]}
    onChange={(event) => update(field, event.target.value)}
  /></label>;

  return <div className="dialog-backdrop"><form ref={dialogRef} className="editor-dialog editor-dialog--small structural-placement-dialog stair-placement-dialog" role="dialog" aria-modal="true" aria-labelledby="stair-placement-title" onSubmit={submit} onKeyDown={keyDown}>
    <h2 id="stair-placement-title">Place stair</h2>
    <p>Plain lengths use your project unit ({displayUnit === 'metric' ? 'metres' : 'feet'}). Explicit units are also accepted. Full 2R+T advisory appears after placement when the run is known.</p>
    <label>Type<select value={stairType} onChange={(event) => setStairType(event.target.value as StairType)}>
      <option value="straight">Straight</option>
      <option value="l-shaped">L-shaped</option>
      <option value="u-shaped">U-shaped</option>
      <option value="winder">Winder</option>
      <option value="spiral">Spiral</option>
    </select></label>
    {lengthField('width', 'Width', true)}
    {lengthField('totalRise', 'Total rise')}
    <label>Number of risers<input required maxLength={MAX_STAIR_PARAMETER_LENGTH} inputMode="numeric" value={values.numRisers} onChange={(event) => update('numRisers', event.target.value)} /></label>
    <label>Landing fraction<input required maxLength={MAX_STAIR_PARAMETER_LENGTH} inputMode="decimal" value={values.landingFraction} onChange={(event) => update('landingFraction', event.target.value)} /></label>
    {riserAdvisory && <p className="property-note" role="note">{riserAdvisory}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="button button--secondary" onClick={onClose}>Cancel</button><button className="button button--primary">Continue</button></div>
  </form></div>;
}