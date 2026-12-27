import { runRate } from '../../../server/src/cricket/scorecard';
import type { Ball, Snapshot } from '../../../shared/types';

export function chipOf(ball: Ball): { label: string; kind: string; spoken: string } {
  if (ball.wicket) return { label: 'W', kind: 'wicket', spoken: 'wicket' };
  if (ball.extraType === 'wide') return { label: 'wd', kind: 'extra', spoken: 'wide' };
  if (ball.extraType === 'noball') return { label: 'nb', kind: 'extra', spoken: 'no ball' };
  if (ball.extraType) return { label: `${ball.extraRuns}lb`, kind: 'extra', spoken: 'leg bye' };
  if (ball.batterRuns === 4) return { label: '4', kind: 'four', spoken: 'four' };
  if (ball.batterRuns === 6) return { label: '6', kind: 'six', spoken: 'six' };
  const runs = ball.batterRuns;
  return { label: String(runs), kind: 'run', spoken: runs === 0 ? 'no run' : runs === 1 ? '1 run' : `${runs} runs` };
}

export function Scoreboard({ snapshot, balls }: { snapshot: Snapshot; balls: Ball[] }) {
  const { scorecard } = snapshot;
  const innings = scorecard.innings.at(-1);
  if (!innings) return <section className="score card">The next match is about to start.</section>;

  const last = balls[0];
  const thisOver = balls
    .filter((b) => last && b.cycle === last.cycle && b.innings === last.innings && b.over === last.over)
    .reverse();
  const need = scorecard.target !== null && innings.innings === 2 ? scorecard.target - innings.runs : null;
  const ballsLeft = scorecard.oversPerInnings * 6 - innings.legalBalls;

  return (
    <section className="score card" aria-label="Scoreboard">
      {/* The key restarts the animation on every new ball. Screen readers get this from App instead. */}
      {last && (last.wicket || last.batterRuns === 4 || last.batterRuns === 6) && (
        <span key={last.seq} className={`burst ${chipOf(last).kind}`} aria-hidden="true">
          {last.wicket ? 'WICKET!' : last.batterRuns === 6 ? 'SIX!' : 'FOUR!'}
        </span>
      )}
      <p className="teams">
        <strong>{innings.battingTeam}</strong> v {innings.bowlingTeam}
      </p>
      <p className="total">
        <span key={`${innings.runs}-${innings.wickets}`} className="runs">
          {innings.runs}/{innings.wickets}
        </span>
        <span className="overs">{innings.overs} overs</span>
      </p>
      <p className="rates">
        Run rate {innings.runRate.toFixed(2)}
        {need !== null && need > 0 && !scorecard.result && (
          <>
            {' · '}Need {need} from {ballsLeft} balls (RRR {runRate(need, ballsLeft).toFixed(2)})
          </>
        )}
      </p>
      {scorecard.target !== null && innings.innings === 2 && (
        <div
          className="chase"
          role="progressbar"
          aria-label="Runs towards the target"
          aria-valuemin={0}
          aria-valuemax={scorecard.target}
          aria-valuenow={Math.min(innings.runs, scorecard.target)}
        >
          <span style={{ width: `${Math.min(100, (innings.runs / scorecard.target) * 100)}%` }} />
        </div>
      )}
      {scorecard.result && <p className="result">{scorecard.result}</p>}
      {last && !scorecard.result && (
        <p className="players">
          {last.batter} facing {last.bowler}
        </p>
      )}
      {thisOver.length > 0 && (
        <p className="over-total">Runs this over: {thisOver.reduce((sum, ball) => sum + ball.runs, 0)}</p>
      )}
      <ol className="over" aria-label="This over">
        {thisOver.map((ball) => {
          const chip = chipOf(ball);
          return (
            <li key={ball.seq} className={`chip ${chip.kind}`}>
              <span aria-hidden="true">{chip.label}</span>
              <span className="sr-only">{chip.spoken}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
