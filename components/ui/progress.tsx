export function Progress({ value, label = 'Прогресс' }: { value: number; label?: string }) {
  const safe = Math.max(0, Math.min(100, value));
  return <div aria-label={`${label}: ${Math.round(safe)}%`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(safe)}>
    <div className="progress-track"><div className="progress-value" style={{ width: `${safe}%` }} /></div>
    <div className="progress-label"><span>{label}</span><span>{Math.round(safe)}%</span></div>
  </div>;
}
