export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand" aria-label="TTL HR — кадровая система">
      <span className="brand-mark" aria-hidden="true"><span>T</span><span>T</span><span>L</span></span>
      {!compact && <span className="brand-wordmark"><strong>TTL HR</strong><small>Кадровая система</small></span>}
    </div>
  );
}
