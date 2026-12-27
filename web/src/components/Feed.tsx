import { Fragment } from 'react';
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
      <ol className="feed card">
        {balls.map((ball, i) => {
          const chip = chipOf(ball);
          // Newest first, so a change of over from the ball above marks where this over ended.
          const newer = balls[i - 1];
          const overEnded =
            newer && (newer.over !== ball.over || newer.innings !== ball.innings || newer.cycle !== ball.cycle);
          return (
            <Fragment key={ball.seq}>
              {overEnded && (
                <li className="over-end">
                  <span>End of over {ball.over}</span>
                  <span>
                    {ball.battingTeam} {ball.score.runs}/{ball.score.wickets}
                  </span>
                </li>
              )}
              <li className="ball">
                <div className="ball-mark">
                  <span className={`chip ${chip.kind}`} aria-hidden="true">
                    {chip.label}
                  </span>
                  <span className="ball-no">
                    {ball.over - 1}.{ball.ball}
                  </span>
                </div>
                <div>
                  <p className="ball-title">
                    {ball.bowler} to {ball.batter}, <strong>{chip.spoken}</strong>
                  </p>
                  <p className="commentary">{ball.commentary ?? '…'}</p>
                </div>
              </li>
            </Fragment>
          );
        })}
      </ol>
    </>
  );
}
