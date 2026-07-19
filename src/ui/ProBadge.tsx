import { useProModeStore } from '../state/proModeStore';

export function ProBadge() {
  const profileDefault = useProModeStore((s) => s.profileDefault);
  const projectOverride = useProModeStore((s) => s.projectOverride);
  const setProjectOverride = useProModeStore((s) => s.setProjectOverride);

  const effective = projectOverride ?? profileDefault;

  return (
    <button
      className={`pro-badge${effective ? ' pro-badge--active' : ''}`}
      aria-pressed={effective}
      onClick={() => setProjectOverride(!effective)}
      title={effective ? 'Pro mode is on. Click to switch to Standard mode for this project.' : 'Standard mode is on. Pro mode is a progressive-disclosure upgrade. Click to enable.'}
    >
      {effective ? 'Pro' : 'Standard'}
    </button>
  );
}
