import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { DisplayUnit } from '../domain/model';
import { formatLength, parseLength } from '../geometry/units';
import { useFocusTrap } from '../ui/useFocusTrap';

export const MAX_STRUCTURAL_PARAMETER_LENGTH = 64;

export type StructuralPlacementParameters =
  | { kind: 'column'; shape: 'rectangular'; width: number; depth: number; height: number }
  | { kind: 'column'; shape: 'circular'; radius: number; height: number }
  | { kind: 'beam'; width: number; depth: number; elevation: number }
  | { kind: 'railing'; height: number; offset: number };

interface StructuralPlacementDialogProps {
  tool: StructuralPlacementParameters['kind'];
  displayUnit: DisplayUnit;
  layerHeight: number;
  onSubmit: (parameters: StructuralPlacementParameters) => void;
  onClose: () => void;
}

function initialLength(value: number, displayUnit: DisplayUnit): string {
  return formatLength(value, displayUnit);
}

export function StructuralPlacementDialog({ tool, displayUnit, layerHeight, onSubmit, onClose }: StructuralPlacementDialogProps) {
  const dialogRef = useFocusTrap<HTMLFormElement>(true);
  const [shape, setShape] = useState<'rectangular' | 'circular'>('rectangular');
  const [values, setValues] = useState(() => ({
    width: initialLength(tool === 'beam' ? 0.3 : 0.4, displayUnit),
    depth: initialLength(0.4, displayUnit),
    radius: initialLength(0.25, displayUnit),
    height: initialLength(tool === 'railing' ? 0.9 : layerHeight, displayUnit),
    elevation: initialLength(Math.max(0, layerHeight - 0.4), displayUnit),
    offset: initialLength(0, displayUnit),
  }));
  const [error, setError] = useState<string | null>(null);
  const title = tool[0].toUpperCase() + tool.slice(1);
  const field = (name: keyof typeof values, label: string) => <label>{label}<input
    required
    maxLength={MAX_STRUCTURAL_PARAMETER_LENGTH}
    inputMode="decimal"
    value={values[name]}
    onChange={(event) => setValues({ ...values, [name]: event.target.value })}
  /></label>;
  const parsed = (name: keyof typeof values, label: string, allowZero = false): number => {
    const value = parseLength(values[name], displayUnit);
    if (value === null || !Number.isFinite(value) || (allowZero ? value < 0 : value <= 0)) {
      throw new Error(`${label} must be ${allowZero ? 'zero or greater' : 'greater than zero'}.`);
    }
    return value;
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      if (tool === 'column') {
        const height = parsed('height', 'Height');
        onSubmit(shape === 'rectangular'
          ? { kind: 'column', shape, width: parsed('width', 'Width'), depth: parsed('depth', 'Depth'), height }
          : { kind: 'column', shape, radius: parsed('radius', 'Radius'), height });
      } else if (tool === 'beam') {
        onSubmit({ kind: 'beam', width: parsed('width', 'Width'), depth: parsed('depth', 'Depth'), elevation: parsed('elevation', 'Elevation', true) });
      } else {
        onSubmit({ kind: 'railing', height: parsed('height', 'Height'), offset: parsed('offset', 'Offset', true) });
      }
    } catch (validationError) {
      setError(validationError instanceof Error ? validationError.message : 'Structural parameters are invalid.');
    }
  };
  const keyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  return <div className="dialog-backdrop"><form ref={dialogRef} className="editor-dialog editor-dialog--small structural-placement-dialog" role="dialog" aria-modal="true" aria-labelledby="structural-placement-title" onSubmit={submit} onKeyDown={keyDown}>
    <h2 id="structural-placement-title">Place {title.toLowerCase()}</h2>
    <p>Plain numbers use your project unit ({displayUnit === 'metric' ? 'metres' : 'feet'}). Explicit units are also accepted.</p>
    {tool === 'column' && <label>Shape<select autoFocus value={shape} onChange={(event) => setShape(event.target.value as typeof shape)}><option value="rectangular">Rectangular</option><option value="circular">Circular</option></select></label>}
    {tool === 'column' && shape === 'rectangular' && <>{field('width', 'Width')}{field('depth', 'Depth')}</>}
    {tool === 'column' && shape === 'circular' && field('radius', 'Radius')}
    {tool === 'column' && field('height', 'Height')}
    {tool === 'beam' && <>{field('width', 'Width')}{field('depth', 'Depth')}{field('elevation', 'Elevation')}</>}
    {tool === 'railing' && <>{field('height', 'Height')}{field('offset', 'Offset')}</>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="button button--secondary" onClick={onClose}>Cancel</button><button className="button button--primary">Continue</button></div>
  </form></div>;
}
