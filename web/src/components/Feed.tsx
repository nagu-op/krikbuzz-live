import type { Ball, Summary } from '../../../shared/types';
import { chipOf } from './Scoreboard';

export function Feed({ balls, summary }: { balls: Ball[]; summary: Summary | null }) {
  if (balls.length === 0) return <p className="empty">No balls yet. The first one is on its way.</p>;

  return (
    <>
      {summary && (
        <article className="card summary">
          <h2>Innings summary</h2>
          <p>{summary.text}</p>
          <ul>
            {summary.highlights.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </article>
      )}
      <ol className="feed">
        {balls.map((ball) => {
          const chip = chipOf(ball);
          return (
            <li key={ball.seq} className={`card ball-${chip.kind}`}>
              <span className={`chip ${chip.kind}`} aria-hidden="true">
                {chip.label}
              </span>
              <div>
                <p className="ball-title">
                  <strong>
                    {ball.over - 1}.{ball.ball}
                  </strong>{' '}
                  {ball.bowler} to {ball.batter}, {chip.spoken}
                </p>
                <p className="commentary">{ball.commentary ?? '…'}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
