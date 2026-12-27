import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ChatMessage } from '../../../shared/types';
import { api, type Session } from '../api';
import { SignIn } from './SignIn';

interface Props {
  messages: ChatMessage[];
  session: Session | null;
  onSignIn: (session: Session) => void;
}

export function Chat({ messages, session, onSignIn }: Props) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLOListElement>(null);

  // Follow new messages.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    setSending(true);
    setError('');
    try {
      // The message appears when the server broadcasts it back, the same way everyone else sees it.
      await api('/api/matches/demo/chat', { token: session!.token, body: { text: draft } });
      setDraft('');
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <section className="card">
        <h2>Fan chat</h2>
        {messages.length === 0 ? (
          <p className="empty">Quiet so far. Say something about the match.</p>
        ) : (
          <ol className="messages" ref={list} aria-live="polite" tabIndex={0} aria-label="Messages">
            {messages.map((m) => (
              <li key={m.id}>
                <span className="avatar" style={{ background: `hsl(${(m.userId * 67) % 360} 55% 40%)` }} aria-hidden="true">
                  {m.name.charAt(0).toUpperCase()}
                </span>
                <p className={m.userId === session?.user.id ? 'bubble mine' : 'bubble'}>
                  <strong>{m.name}</strong> {m.text}
                </p>
              </li>
            ))}
          </ol>
        )}
        {session && (
          <form className="composer" onSubmit={send}>
            <label className="sr-only" htmlFor="chat-text">
              Your message
            </label>
            <input id="chat-text" value={draft} maxLength={280} onChange={(e) => setDraft(e.target.value)} placeholder="Cheer your team…" />
            <button className="primary" disabled={sending}>
              Send
            </button>
          </form>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
      {!session && <SignIn reason="Sign in to join the chat." onSignIn={onSignIn} />}
    </>
  );
}
