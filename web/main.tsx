import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { authErrors, passwordMaxLength, passwordMinLength, usernamePattern } from '../shared/credentials.ts';
import type { PublicUser } from '../shared/credentials.ts';
import './style.css';

type Mode = 'register' | 'login';
type Session = 'loading' | 'unavailable' | 'ready' | PublicUser;
type AuthResponse = { user?: PublicUser | null; code?: keyof typeof authErrors };

async function auth(path: string, body?: unknown) {
  const options = body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
  return fetch('/api/auth/' + path, options);
}

function App() {
  const [session, setSession] = useState<Session>('loading');
  const [mode, setMode] = useState<Mode>('register');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const registering = mode === 'register';

  async function loadSession() {
    setSession('loading');
    try {
      const response = await auth('me');
      if (response.status === 401) {
        setSession('ready');
        return;
      }
      if (!response.ok) throw new Error();
      const { user } = await response.json() as AuthResponse;
      setSession(user ?? 'ready');
    } catch {
      setSession('unavailable');
    }
  }

  useEffect(() => { void loadSession(); }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setFailure('');

    try {
      const response = await auth(mode, {
        username: String(form.get('username')).trim(),
        password: String(form.get('password')),
      });
      const { user, code } = await response.json() as AuthResponse;
      if (response.ok && user) setSession(user);
      else setFailure(code && authErrors[code] ? authErrors[code] : authErrors.REQUEST_FAILED);
    } catch {
      setFailure(authErrors.REQUEST_FAILED);
    } finally {
      setPending(false);
    }
  }

  async function logout() {
    setPending(true);
    setFailure('');

    try {
      const response = await auth('logout', {});
      if (!response.ok) throw new Error();
      setMode('login');
      setSession('ready');
    } catch {
      setFailure(authErrors.REQUEST_FAILED);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="page">
      <section className="account">
        <div className="brand">
          <span className="brand-icon" aria-hidden="true"><i /><i /><i /></span>
          Перекличка
        </div>

        {session === 'loading' && <p role="status">Проверяем сессию…</p>}

        {session === 'unavailable' && (
          <div className="panel">
            <h1>Не удалось подключиться</h1>
            <p>Проверь соединение и попробуй снова.</p>
            <button type="button" className="primary" onClick={loadSession}>Повторить</button>
          </div>
        )}

        {session === 'ready' && (
          <div className="panel">
            <h1>{registering ? 'Создать аккаунт' : 'Войти в аккаунт'}</h1>
            <form key={mode} onSubmit={submit}>
              <label>
                Имя пользователя
                <input name="username" placeholder="Например, alex_17" autoComplete="username"
                  autoCapitalize="none" spellCheck={false} pattern={usernamePattern}
                  maxLength={24} aria-describedby={registering ? 'username-hint' : undefined} required />
                {registering && <span id="username-hint">3–24 символа. Латиница, цифры и подчёркивание.</span>}
              </label>
              <label>
                Пароль
                <input name="password" type="password"
                  autoComplete={registering ? 'new-password' : 'current-password'}
                  minLength={registering ? passwordMinLength : undefined}
                  maxLength={passwordMaxLength} aria-describedby={registering ? 'password-hint' : undefined} required />
                {registering && <span id="password-hint">Не менее {passwordMinLength} символов.</span>}
              </label>
              {failure && <p className="error" role="alert">{failure}</p>}
              <button type="submit" className="primary" disabled={pending}>
                {pending ? 'Подождите…' : registering ? 'Зарегистрироваться' : 'Войти'}
              </button>
            </form>
            <div className="switch">
              {registering ? 'Уже есть аккаунт?' : 'Ещё нет аккаунта?'}
              <button type="button" className="text-button" disabled={pending} onClick={() => {
                setMode(registering ? 'login' : 'register');
                setFailure('');
              }}>{registering ? 'Войти' : 'Создать'}</button>
            </div>
          </div>
        )}

        {typeof session === 'object' && (
          <div className="panel">
            <h1>Привет, @{session.username}!</h1>
            {failure && <p className="error" role="alert">{failure}</p>}
            <button type="button" className="primary" onClick={logout} disabled={pending}>
              {pending ? 'Подождите…' : 'Выйти из аккаунта'}
            </button>
          </div>
        )}
      </section>
      <div className="illustration" aria-hidden="true">
        <div className="grid" />
        <div className="mark"><span /><span /><span /></div>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(error => console.warn(error));
  });
}
