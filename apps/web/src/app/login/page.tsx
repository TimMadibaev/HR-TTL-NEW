import type { Metadata } from 'next';
import { LoginForm } from '@/components/login-form';
import { OrganizationName } from '@/components/organization-brand';
import { Brand } from '@/components/brand';

export const metadata: Metadata = { title: 'Вход' };

export default function LoginPage() {
  return (
    <main id="main-content" className="login-page">
      <div className="login-shell">
        <section className="login-story" aria-label="О системе TTL HR">
          <div className="login-story-grid" aria-hidden="true" />
          <Brand login />
          <div className="login-story-copy">
            <h1>Единая<br />кадровая<br />система</h1>
          </div>
          <div className="login-story-footer">ЗАО «<OrganizationName short cyrillicShort />» © {new Date().getFullYear()}</div>
        </section>

        <section className="login-form-panel" aria-labelledby="login-heading">
          <div className="login-mobile-brand"><Brand login /></div>
          <div className="login-form-wrap">
            <h2 id="login-heading" className="login-kicker">Доступ к системе</h2>
            <LoginForm />
            <p className="login-help">Нет доступа? Обратитесь к администратору системы.</p>
          </div>
        </section>
      </div>
    </main>
  );
}
