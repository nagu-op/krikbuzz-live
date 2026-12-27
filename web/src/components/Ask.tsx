import { useState, type FormEvent } from 'react';
import { api, type Session } from '../api';
import { SignIn } from './SignIn';

const SUGGESTIONS = ['Who is the top scorer?', 'What is the score?', 'Who has the most wickets?'];

// Speech recognition is built into Chrome and Safari. Other browsers simply do not get the mic button.
const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

interface Exchange {
  id: number;
  question: string;
  answer: string;
}

export function Ask({ session, onSignIn }: { session: Session | null; onSignIn: (session: Session) => void }) {
  const [draft, setDraft] = useState('');
  const [history, setHistory] = useState<Exchange[]>([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');

  if (!session) return <SignIn reason="Sign in to ask about the match." onSignIn={onSignIn} />;

  async function ask(question: string) {
    if (question.trim().length < 2 || busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await api<{ answer: string }>('/api/matches/demo/ask', { token: session!.token, body: { question } });
      setHistory((current) => [{ id: Date.now(), question, answer: data.answer }, ...current].slice(0, 10));
      setDraft('');
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function listen() {
    const recognition = new Recognition();
    recognition.lang = 'en-IN';
    recognition.onresult = (event: any) => void ask(event.results[0][0].transcript);
    recognition.onerror = () => setError('Could not hear you. Check the microphone permission.');
    recognition.onend = () => setListening(false);
    setError('');
    setListening(true);
    recognition.start();
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void ask(draft);
  };

  return (
    <section className="card">
      <h2>Ask the match</h2>
      <p className="muted">Answers come only from this match's ball-by-ball data.</p>
      <div className="suggestions">
        {SUGGESTIONS.map((s) => (
          <button key={s} onClick={() => ask(s)} disabled={busy}>
            {s}
          </button>
        ))}
      </div>
      <form className="composer" onSubmit={submit}>
        <label className="sr-only" htmlFor="ask-text">
          Your question
        </label>
        <input id="ask-text" value={draft} maxLength={200} onChange={(e) => setDraft(e.target.value)} placeholder="How many runs do they need?" />
        {Recognition && (
          <button type="button" onClick={listen} disabled={busy || listening} aria-label="Ask by voice">
            {listening ? (
              '…'
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            )}
          </button>
        )}
        <button className="primary" disabled={busy}>
          Ask
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <ul className="answers" aria-live="polite">
        {history.map((h) => (
          <li key={h.id}>
            <p className="muted">{h.question}</p>
            <p>{h.answer}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
