'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowRight, faEye, faEyeSlash, faLock, faShieldHalved } from '@fortawesome/free-solid-svg-icons';
import { ApiError, login } from '@/lib/api';

export function LoginForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    const data = new FormData(event.currentTarget);
    try {
      await login({
        email: String(data.get('email') ?? '').trim(),
        password: String(data.get('password') ?? ''),
        totpCode: String(data.get('totpCode') ?? '').trim(),
      });
      router.replace('/dashboard');
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Не удалось войти. Повторите попытку.');
      setPending(false);
    }
  }

  return (
    <form className="login-form" onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="email">Рабочая почта</label>
        <input id="email" name="email" type="email" autoComplete="username" placeholder="name@company.tj" required maxLength={254} disabled={pending} />
      </div>
      <div className="field">
        <label htmlFor="password">Пароль</label>
        <div className="input-with-action">
          <input id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Введите пароль" required maxLength={1024} disabled={pending} />
          <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'} title={showPassword ? 'Скрыть пароль' : 'Показать пароль'} aria-pressed={showPassword} disabled={pending}>
            <FontAwesomeIcon icon={showPassword ? faEyeSlash : faEye} />
          </button>
        </div>
      </div>
      <div className="field">
        <label htmlFor="totpCode">Код 2FA <span className="field-optional">если включён</span></label>
        <div className="input-leading-icon">
          <FontAwesomeIcon icon={faLock} aria-hidden="true" />
          <input id="totpCode" name="totpCode" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} placeholder="6 цифр или оставьте пустым" title="Введите 6 цифр из приложения аутентификации, если 2FA включена" disabled={pending} />
        </div>
        <p className="field-hint"><FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" /> Код требуется только для аккаунтов с включённой 2FA.</p>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="primary-button login-submit" type="submit" disabled={pending}>
        <span>{pending ? 'Проверяем данные…' : 'Войти в систему'}</span>
        {!pending && <FontAwesomeIcon icon={faArrowRight} aria-hidden="true" />}
      </button>
    </form>
  );
}
