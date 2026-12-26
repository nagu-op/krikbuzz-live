import { useState, type FormEvent } from 'react';
import { api, type Session } from '../api';

export function SignIn({ reason, onSignIn }: { reason: string; onSignIn: (session: Session) => void }) {
  const [signingUp, setSigningUp] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = Object.fromEntries(new FormData(event.currentTarget));
      onSignIn(await api<Session>(`/api/auth/${signingUp ? 'signup' : 'login'}`, { body }));
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>{signingUp ? 'Create an account' : 'Log in'}</h2>
      <p className="muted">{reason}</p>
      {signingUp && (
        <label>
          Name
          <input name="name" required maxLength={40} autoComplete="nickname" />
        </label>
      )}
      <label>
        Email
        <input name="email" type="email" required autoComplete="email" />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          required
          minLength={6}
          autoComplete={signingUp ? 'new-password' : 'current-password'}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? 'Please wait…' : signingUp ? 'Sign up' : 'Log in'}
      </button>
      <button type="button" className="link" onClick={() => setSigningUp(!signingUp)}>
        {signingUp ? 'I already have an account' : 'I need an account'}
      </button>
    </form>
  );
}
