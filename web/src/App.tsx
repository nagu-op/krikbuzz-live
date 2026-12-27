import { useState, type KeyboardEvent } from 'react';
import { loadSession, saveSession, type Session } from './api';
import { Ask } from './components/Ask';
import { Card } from './components/Card';
import { Chat } from './components/Chat';
import { Feed } from './components/Feed';
import { Predict } from './components/Predict';
import { Scoreboard } from './components/Scoreboard';
import { useLiveMatch } from './useLiveMatch';

const TABS = ['Live', 'Scorecard', 'Predict', 'Chat', 'Ask'] as const;
type Tab = (typeof TABS)[number];

const ICONS: Record<Tab, string> = { Live: '🏏', Scorecard: '📊', Predict: '🎯', Chat: '💬', Ask: '✨' };

const STATUS = { connecting: 'Connecting…', live: 'Live', reconnecting: 'Reconnecting…', offline: 'Offline' };

export function App() {
  const match = useLiveMatch();
  const [tab, setTab] = useState<Tab>('Live');
  const [session, setSession] = useState<Session | null>(loadSession);

  const signIn = (next: Session | null) => {
    saveSession(next);
    setSession(next);
  };

  // Arrow keys move between tabs, as screen reader and keyboard users expect.
  function onKeyDown(event: KeyboardEvent) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length]!;
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  }

  // Read out only the moments that matter, so screen reader users are not flooded.
  const latest = match.balls[0];
  const announcement =
    latest && (latest.wicket || latest.batterRuns >= 4)
      ? `${latest.wicket ? 'Wicket' : latest.batterRuns === 6 ? 'Six' : 'Four'}. ${latest.score.runs} for ${latest.score.wickets}.`
      : '';

  return (
    <>
      <header>
        <h1>
          Krikbuzz <span>Live</span>
        </h1>
        <span className={`status ${match.connection}`} role="status">
          {STATUS[match.connection]}
        </span>
        {session && (
          <button className="link" onClick={() => signIn(null)}>
            Sign out
          </button>
        )}
      </header>

      <main>
        {match.connection === 'offline' && match.snapshot && (
          <p className="banner">You are offline. Showing the last saved scorecard.</p>
        )}
        <p className="sr-only" aria-live="assertive">
          {announcement}
        </p>

        {!match.snapshot ? (
          <div className="card">
            {match.error ? (
              <p className="error" role="alert">
                {match.error} Retrying…
              </p>
            ) : (
              <div className="skeleton">
                <p className="muted">Loading the match…</p>
                <span />
                <span />
                <span />
              </div>
            )}
          </div>
        ) : (
          <>
            <Scoreboard snapshot={match.snapshot} balls={match.balls} />
            <div className="tabs" role="tablist" aria-label="Match sections" onKeyDown={onKeyDown}>
              {TABS.map((name) => (
                <button
                  key={name}
                  id={`tab-${name}`}
                  role="tab"
                  aria-selected={tab === name}
                  aria-controls="panel"
                  tabIndex={tab === name ? 0 : -1}
                  onClick={() => setTab(name)}
                >
                  <span className="tab-icon" aria-hidden="true">
                    {ICONS[name]}
                  </span>
                  {name}
                </button>
              ))}
            </div>
            <div key={tab} id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
              {tab === 'Live' && <Feed balls={match.balls} summary={match.summary} />}
              {tab === 'Scorecard' && <Card scorecard={match.snapshot.scorecard} />}
              {tab === 'Predict' && (
                <Predict snapshot={match.snapshot} session={session} overs={match.overs} onSignIn={signIn} />
              )}
              {tab === 'Chat' && <Chat messages={match.chat} session={session} onSignIn={signIn} />}
              {tab === 'Ask' && <Ask session={session} onSignIn={signIn} />}
            </div>
          </>
        )}
      </main>
    </>
  );
}
