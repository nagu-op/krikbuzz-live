import { formatOvers, runRate } from '../../../server/src/cricket/scorecard';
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

  const first = innings.innings === 2 ? scorecard.innings[0] : undefined;
  const last = balls[0];
  const thisOver = balls
    .filter((b) => last && b.cycle === last.cycle && b.innings === last.innings && b.over === last.over)
    .reverse();
  const need = scorecard.target !== null && innings.innings === 2 ? scorecard.target - innings.runs : null;
  const ballsLeft = scorecard.oversPerInnings * 6 - innings.legalBalls;
  const atCrease =
    last && !scorecard.result
      ? innings.batters.filter((b) => !b.out && (b.name === last.batter || b.name === last.nonStriker))
      : [];
  const bowler = last && !scorecard.result ? innings.bowlers.find((b) => b.name === last.bowler) : undefined;

  return (
    <section className="score card" aria-label="Scoreboard">
      {first && (
        <p className="team">
          <span>{first.battingTeam}</span>
          <span>
            {first.runs}/{first.wickets} <small>({first.overs})</small>
          </span>
        </p>
      )}
      <p className="team batting">
        <span>{innings.battingTeam}</span>
        <span>
          <b>
            {innings.runs}/{innings.wickets}
          </b>{' '}
          <small>({innings.overs})</small>
        </span>
      </p>
      {!first && (
        <p className="team">
          <span>{innings.bowlingTeam}</span>
          <span>
            <small>Yet to bat</small>
          </span>
        </p>
      )}

      {scorecard.result ? (
        <p className="equation">{scorecard.result}</p>
      ) : (
        need !== null &&
        need > 0 && (
          <p className="equation">
            {innings.battingTeam} need {need} {need === 1 ? 'run' : 'runs'} in {ballsLeft} {ballsLeft === 1 ? 'ball' : 'balls'}
          </p>
        )
      )}
      {need !== null && (
        <div
          className="chase"
          role="progressbar"
          aria-label="Runs towards the target"
          aria-valuemin={0}
          aria-valuemax={scorecard.target!}
          aria-valuenow={Math.min(innings.runs, scorecard.target!)}
        >
          <span style={{ width: `${Math.min(100, (innings.runs / scorecard.target!) * 100)}%` }} />
        </div>
      )}
      <p className="rates">
        CRR <b>{innings.runRate.toFixed(2)}</b>
        {need !== null && need > 0 && !scorecard.result && (
          <>
            RRR <b>{runRate(need, ballsLeft).toFixed(2)}</b>
          </>
        )}
        {scorecard.target !== null && innings.innings === 2 && (
          <>
            Target <b>{scorecard.target}</b>
          </>
        )}
      </p>

      {atCrease.length > 0 && (
        <table className="crease">
          <thead>
            <tr>
              <th scope="col">Batter</th>
              <th scope="col">R</th>
              <th scope="col">B</th>
              <th scope="col">4s</th>
              <th scope="col">6s</th>
            </tr>
          </thead>
          <tbody>
            {atCrease.map((b) => (
              <tr key={b.name}>
                <th scope="row">
                  {b.name}
                  {b.name === last!.batter ? ' *' : ''}
                </th>
                <td>{b.runs}</td>
                <td>{b.balls}</td>
                <td>{b.fours}</td>
                <td>{b.sixes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {bowler && (
        <p className="bowling">
          <span>{bowler.name}</span>
          <span>
            {bowler.wickets}/{bowler.runs} <small>({formatOvers(bowler.balls)})</small>
          </span>
        </p>
      )}

      {thisOver.length > 0 && (
        <div className="this-over">
          <span aria-hidden="true">This over</span>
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
          <b>{thisOver.reduce((sum, ball) => sum + ball.runs, 0)}</b>
        </div>
      )}
    </section>
  );
}
