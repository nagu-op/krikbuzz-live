import { useEffect, useState } from 'react';
import { nextOpenOver } from '../../../server/src/cricket/scorecard';
import type { Bucket, LeaderboardRow, Prediction, Snapshot } from '../../../shared/types';
import { api, type Session } from '../api';
import { SignIn } from './SignIn';

const BUCKETS: Bucket[] = ['0-5', '6-10', '11+'];

interface Props {
  snapshot: Snapshot;
  session: Session | null;
  overs: number;
  onSignIn: (session: Session) => void;
}

export function Predict({ snapshot, session, overs, onSignIn }: Props) {
  const [mine, setMine] = useState<Prediction[]>([]);
  const [board, setBoard] = useState<LeaderboardRow[] | null>(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const last = snapshot.recentBalls.at(-1);
  const target = nextOpenOver(snapshot.scorecard, last ?? { cycle: snapshot.scorecard.cycle, innings: 1, over: 0 });
  const chosen = mine.find((p) => p.cycle === target.cycle && p.innings === target.innings && p.over === target.over);
  const token = session?.token;

  const loadBoard = () =>
    api<{ leaderboard: LeaderboardRow[] }>('/api/matches/demo/leaderboard')
      .then((data) => setBoard(data.leaderboard))
      .catch((problem) => setError(problem.message));

  // Refresh when an over has been scored.
  useEffect(() => {
    void loadBoard();
    if (token) {
      api<{ predictions: Prediction[] }>('/api/matches/demo/predictions/me', { token })
        .then((data) => setMine(data.predictions))
        .catch((problem) => setError(problem.message));
    }
  }, [overs, token]);

  useEffect(() => setError(''), [target.over, target.innings]);

  async function predict(bucket: Bucket) {
    setSending(true);
    setError('');
    try {
      const data = await api<{ prediction: Prediction }>('/api/matches/demo/predictions', {
        token,
        body: { ...target, bucket },
      });
      setMine((current) => [data.prediction, ...current]);
      void loadBoard();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {session ? (
        <section className="card">
          <h2>
            Runs in over {target.over}, innings {target.innings}
          </h2>
          <p className="muted">Locks when the over starts. 10 points for the right range, 3 for the one next to it.</p>
          <div className="buckets" role="group" aria-label="Choose a run range">
            {BUCKETS.map((bucket) => (
              <button
                key={bucket}
                className="bucket"
                aria-pressed={chosen?.bucket === bucket}
                disabled={sending || Boolean(chosen)}
                onClick={() => predict(bucket)}
              >
                {bucket}
              </button>
            ))}
          </div>
          <p role="status">{chosen ? `Locked in: ${chosen.bucket} for over ${chosen.over}.` : ''}</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {mine.length > 0 && (
            <ul className="history">
              {mine.slice(0, 4).map((p) => (
                <li key={`${p.cycle}-${p.innings}-${p.over}`}>
                  Over {p.over} (innings {p.innings}): {p.bucket}{' '}
                  <strong>{p.points === null ? 'waiting' : `+${p.points}`}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <SignIn reason="Sign in to predict overs and join the leaderboard." onSignIn={onSignIn} />
      )}

      <section className="card">
        <h2>Leaderboard</h2>
        {board === null ? (
          <p className="muted">Loading…</p>
        ) : board.length === 0 ? (
          <p className="empty">No predictions yet. Be the first.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col">Fan</th>
                <th scope="col">Exact</th>
                <th scope="col">Points</th>
              </tr>
            </thead>
            <tbody>
              {board.map((row) => (
                <tr key={row.userId} className={row.userId === session?.user.id ? 'me' : ''}>
                  <th scope="row">
                    {['🥇', '🥈', '🥉'][row.rank - 1] ?? `${row.rank}.`} {row.name}
                  </th>
                  <td>{row.exact}</td>
                  <td>{row.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
