function LoginScreen({ onLogin }) {
  const { TextInput } = window.TTL;
  const [email, setEmail] = React.useState('m.sharipova@ttl.tj');
  const [pwd, setPwd] = React.useState('');
  const [err, setErr] = React.useState(null);
  const [loading, setLoading] = React.useState(false);
  const submit = (e) => {
    e.preventDefault();
    if (!pwd) { setErr('Введите пароль'); return; }
    setErr(null); setLoading(true);
    setTimeout(() => { setLoading(false); onLogin(); }, 700);
  };
  return (
    <div className="auth-page">
      <div className="auth-shell">
        <div className="auth-brand">
          <div className="auth-mark" aria-hidden="true">ТТЛ</div>
          <h1 className="auth-title">Единая кадровая система</h1>
          <div className="auth-foot">ЗАО «ТТЛ» © 2026</div>
        </div>
        <form className="auth-form" onSubmit={submit} noValidate>
          <div>
            <h2 className="auth-h">Вход</h2>
            <p className="auth-sub">Используйте корпоративную почту и пароль</p>
          </div>
          <TextInput className="auth-input" label="Электронная почта" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
          <TextInput className="auth-input" label="Пароль" type="password" value={pwd} onChange={(e) => setPwd(e.target.value)} error={err} autoComplete="current-password" required placeholder="Любой пароль для демо" />
          <button type="submit" className="ttl-btn ttl-btn--primary ttl-btn--block auth-submit" aria-busy={loading || undefined}>
            {loading ? <span className="ttl-spinner" aria-hidden="true"></span> : null}
            <span>{loading ? 'Входим…' : 'Войти'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
