import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { DisplayUnit, RoofType } from '../domain/model';
import { formatLength, parseLength } from '../geometry/units';
import { useFocusTrap } from '../ui/useFocusTrap';

export const MAX_REGION_PARAMETER_LENGTH = 64;

export type RegionPlacementParameters =
  | { kind: 'slab'; thickness: number; elevation: number }
  | { kind: 'zone'; name: string; color: string }
  | { kind: 'roof'; roofType: RoofType; pitch: number; overhang: number; fasciaDepth: number; elevation: number; thickness: number; ridgeDirection: number }
  | { kind: 'site-pad'; name: string; elevation: number };

interface RegionPlacementDialogProps {
  tool: RegionPlacementParameters['kind'];
  displayUnit: DisplayUnit;
  defaultName?: string;
  defaultColor?: string;
  onSubmit: (parameters: RegionPlacementParameters) => void;
  onClose: () => void;
}

export function RegionPlacementDialog({ tool, displayUnit, defaultName = '', defaultColor = '#5f8f78', onSubmit, onClose }: RegionPlacementDialogProps) {
  const dialogRef = useFocusTrap<HTMLFormElement>(true);
  const [values, setValues] = useState(() => ({
    thickness: formatLength(0.2, displayUnit),
    elevation: formatLength(0, displayUnit),
    name: defaultName,
    color: defaultColor,
    roofType: 'flat' as RoofType,
    pitch: '0',
    overhang: formatLength(0.3, displayUnit),
    fasciaDepth: formatLength(0.15, displayUnit),
    ridgeDirection: '0',
  }));
  const [error, setError] = useState<string | null>(null);
  const title = tool === 'site-pad' ? 'site pad' : tool;
  const update = (name: keyof typeof values, value: string) => setValues((current) => ({ ...current, [name]: value }));
  const length = (name: 'thickness' | 'elevation' | 'overhang' | 'fasciaDepth', label: string, constraint: 'finite' | 'positive' | 'nonnegative'): number => {
    const parsed = parseLength(values[name], displayUnit);
    if (parsed === null || !Number.isFinite(parsed)
      || (constraint === 'positive' && parsed <= 0)
      || (constraint === 'nonnegative' && parsed < 0)) {
      throw new Error(`${label} must be ${constraint === 'positive' ? 'greater than zero' : constraint === 'nonnegative' ? 'zero or greater' : 'a finite length'}.`);
    }
    return parsed;
  };
  const name = (label: string): string => {
    const trimmed = values.name.trim();
    if (trimmed.length < 1 || trimmed.length > 80) throw new Error(`${label} must contain between 1 and 80 characters.`);
    return trimmed;
  };
  const number = (field: 'pitch' | 'ridgeDirection', label: string, min?: number, max?: number): number => {
    const parsed = Number(values[field]);
    if (!Number.isFinite(parsed) || (min !== undefined && parsed < min) || (max !== undefined && parsed > max)) {
      throw new Error(`${label} must be a finite number${min !== undefined && max !== undefined ? ` from ${min} to ${max}` : ''}.`);
    }
    return parsed;
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      if (tool === 'slab') onSubmit({ kind: tool, thickness: length('thickness', 'Thickness', 'positive'), elevation: length('elevation', 'Elevation', 'finite') });
      else if (tool === 'zone') {
        if (!/^#[0-9a-f]{6}$/i.test(values.color)) throw new Error('Color must use #rrggbb format.');
        onSubmit({ kind: tool, name: name('Zone name'), color: values.color.toLowerCase() });
      } else if (tool === 'roof') {
        onSubmit({
          kind: tool,
          roofType: values.roofType,
          pitch: number('pitch', 'Pitch', 0, 89),
          overhang: length('overhang', 'Overhang', 'nonnegative'),
          fasciaDepth: length('fasciaDepth', 'Fascia depth', 'nonnegative'),
          elevation: length('elevation', 'Elevation', 'finite'),
          thickness: length('thickness', 'Thickness', 'positive'),
          ridgeDirection: number('ridgeDirection', 'Ridge direction') * Math.PI / 180,
        });
      } else onSubmit({ kind: tool, name: name('Pad name'), elevation: length('elevation', 'Elevation', 'finite') });
    } catch (validationError) {
      setError(validationError instanceof Error ? validationError.message : 'Region parameters are invalid.');
    }
  };
  const keyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };
  const lengthField = (field: 'thickness' | 'elevation' | 'overhang' | 'fasciaDepth', label: string, autoFocus = false) => <label>{label}<input autoFocus={autoFocus} required maxLength={MAX_REGION_PARAMETER_LENGTH} inputMode="decimal" value={values[field]} onChange={(event) => update(field, event.target.value)} /></label>;

  return <div className="dialog-backdrop"><form ref={dialogRef} className="editor-dialog editor-dialog--small structural-placement-dialog region-placement-dialog" role="dialog" aria-modal="true" aria-labelledby="region-placement-title" onSubmit={submit} onKeyDown={keyDown}>
    <h2 id="region-placement-title">Place {title}</h2>
    <p>Plain lengths use your project unit ({displayUnit === 'metric' ? 'metres' : 'feet'}). Explicit units are also accepted.</p>
    {tool === 'slab' && <>{lengthField('thickness', 'Thickness', true)}{lengthField('elevation', 'Elevation')}</>}
    {tool === 'zone' && <><label>Name<input autoFocus required maxLength={MAX_REGION_PARAMETER_LENGTH} value={values.name} onChange={(event) => update('name', event.target.value)} /></label><label>Color<input required maxLength={MAX_REGION_PARAMETER_LENGTH} value={values.color} onChange={(event) => update('color', event.target.value)} /></label></>}
    {tool === 'roof' && <>
      <label>Type<select autoFocus value={values.roofType} onChange={(event) => setValues((current) => ({ ...current, roofType: event.target.value as RoofType }))}><option value="flat">Flat</option><option value="shed">Shed</option><option value="gable">Gable</option><option value="hip">Hip</option></select></label>
      <label>Pitch (degrees)<input required maxLength={MAX_REGION_PARAMETER_LENGTH} inputMode="decimal" value={values.pitch} onChange={(event) => update('pitch', event.target.value)} /></label>
      {lengthField('overhang', 'Overhang')}{lengthField('fasciaDepth', 'Fascia depth')}{lengthField('elevation', 'Elevation')}{lengthField('thickness', 'Thickness')}
      <label>Ridge direction (degrees)<input required maxLength={MAX_REGION_PARAMETER_LENGTH} inputMode="decimal" value={values.ridgeDirection} onChange={(event) => update('ridgeDirection', event.target.value)} /></label>
    </>}
    {tool === 'site-pad' && <><label>Name<input autoFocus required maxLength={MAX_REGION_PARAMETER_LENGTH} value={values.name} onChange={(event) => update('name', event.target.value)} /></label>{lengthField('elevation', 'Elevation')}</>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="button button--secondary" onClick={onClose}>Cancel</button><button className="button button--primary">Continue</button></div>
  </form></div>;
}
