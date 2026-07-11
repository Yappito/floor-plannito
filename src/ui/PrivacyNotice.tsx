export function PrivacyNotice({ compact = false }: { compact?: boolean }) {
  return (
    <aside className={compact ? 'privacy-notice privacy-notice--compact' : 'privacy-notice'} aria-label="Local storage notice">
      <span className="privacy-notice__icon" aria-hidden="true">⌂</span>
      <div>
        <strong>Private to this browser</strong>
        <p>Your plans and imported assets stay on this device. No cloud, account, or telemetry is connected.</p>
      </div>
    </aside>
  );
}
