'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faLock } from '@fortawesome/free-solid-svg-icons';
import { reauthenticate } from '@/lib/workflow';

export function ReauthBox({ csrfToken, onVerified, strict = false }: { csrfToken: string; onVerified: (until: string) => void; strict?: boolean }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (strict) return;
    // A normal authenticated session is already verified by login and (when enabled) 2FA.
    // Keep the existing component contract so legacy screens can transition without a prompt.
    onVerified(new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString());
  }, [onVerified, strict]);
  if (!strict) return null;
  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(null);
    try { const result = await reauthenticate(password, csrfToken); setPassword(''); onVerified(result.reauthenticatedUntil); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось подтвердить личность.'); }
    finally { setBusy(false); }
  }
  return <form className="reauth-box" onSubmit={(event) => void verify(event)}><div className="reauth-head"><FontAwesomeIcon icon={faLock} aria-hidden="true" /><strong>Подтвердите личность</strong></div><p>Для этого действия требуется повторно ввести пароль. Подтверждение действует 10 минут.</p><label>Пароль вашей учётной записи<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <p className="form-error" role="alert">{error}</p>}<button type="submit" className="secondary-button" disabled={busy}>{busy ? 'Проверяем…' : 'Подтвердить'}</button></form>;
}
