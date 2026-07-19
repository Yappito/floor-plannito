import { useThemeStore, type RenderTheme } from '../state/themeStore';

const THEMES: { id: RenderTheme; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'blueprint', label: 'Blueprint' },
  { id: 'sketch', label: 'Sketch' },
];

export function ThemeToggle() {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  return (
    <div className="segmented theme-toggle" aria-label="Render theme">
      {THEMES.map((t) => (
        <button
          key={t.id}
          className={theme === t.id ? 'is-active' : ''}
          aria-pressed={theme === t.id}
          onClick={() => setTheme(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
