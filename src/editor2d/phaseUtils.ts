/**
 * Shared phase visibility predicate and phase-opacity helper.
 * Missing phase (undefined) is treated as `existing`.
 *
 * Phase matrix:
 *   all:        existing normal; demolition amber dashed; new solid green.
 *   existing:   existing only.
 *   demolition: existing neutral 35% opacity; demolition amber dashed; new hidden.
 *   new-work:   existing neutral 35% opacity; demolition hidden; new solid green.
 */
export function isPhaseVisible(
  phase: string | undefined | null,
  filter: 'all' | 'existing' | 'demolition' | 'new',
): boolean {
  const effectivePhase = phase || 'existing';
  if (filter === 'all') return true;
  if (filter === 'existing') return effectivePhase === 'existing';
  if (filter === 'demolition') return effectivePhase === 'existing' || effectivePhase === 'demolition';
  if (filter === 'new') return effectivePhase === 'existing' || effectivePhase === 'new';
  return true;
}

/** Phase opacity for non-matching phases when the filter is demolition or new-work. */
export function phaseOpacity(
  phase: string | undefined | null,
  filter: 'all' | 'existing' | 'demolition' | 'new',
): number {
  const effectivePhase = phase || 'existing';
  if (filter === 'all') return 1;
  if (filter === 'demolition') return effectivePhase === 'existing' ? 0.35 : 1;
  if (filter === 'new') return effectivePhase === 'existing' ? 0.35 : 1;
  return 1;
}

/** Canvas stroke style for a given phase. */
export function phaseStrokeStyle(
  phase: string | undefined | null,
  filter: 'all' | 'existing' | 'demolition' | 'new',
  defaultStyle: string,
): { strokeStyle: string; lineDash: number[] | undefined } {
  const effectivePhase = phase || 'existing';
  if (filter === 'all') {
    if (effectivePhase === 'demolition') return { strokeStyle: '#c87830', lineDash: [6, 3] };
    if (effectivePhase === 'new') return { strokeStyle: '#2d7a4a', lineDash: undefined };
    return { strokeStyle: defaultStyle, lineDash: undefined };
  }
  if (filter === 'demolition' && effectivePhase === 'demolition') {
    return { strokeStyle: '#c87830', lineDash: [6, 3] };
  }
  if (filter === 'new' && effectivePhase === 'new') {
    return { strokeStyle: '#2d7a4a', lineDash: undefined };
  }
  return { strokeStyle: defaultStyle, lineDash: undefined };
}
