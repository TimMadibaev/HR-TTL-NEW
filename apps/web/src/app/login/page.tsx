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
          <Brand />
          <div className="login-story-copy">
            <div className="eyebrow-light"><span className="eyebrow-line" /> Единая кадровая система</div>
            <h1>Люди и структура<br />компании — <em>в порядке.</em></h1>
            <p>Актуальная схема подразделений и должностей в одном защищённом рабочем пространстве.</p>
          </div>
          <div className="login-story-footer"><span className="story-dot" /> <OrganizationName /></div>
        </section>

        <section className="login-form-panel" aria-labelledby="login-heading">
          <div className="login-mobile-brand"><Brand /></div>
          <div className="login-form-wrap">
            <div className="login-kicker">Доступ к системе</div>
            <h2 id="login-heading">Вход · <OrganizationName short /></h2>
            <p className="login-intro">Введите рабочую почту, пароль и код из приложения аутентификации.</p>
            <LoginForm />
            <p className="login-help">Нет доступа? Обратитесь к администратору системы.</p>
          </div>
          <p className="login-privacy">Доступ разрешён только уполномоченным сотрудникам.</p>
        </section>
      </div>
    </main>
  );
}
