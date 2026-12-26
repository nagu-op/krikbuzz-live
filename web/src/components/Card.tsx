import { formatOvers } from '../../../server/src/cricket/scorecard';
import type { Scorecard } from '../../../shared/types';

export function Card({ scorecard }: { scorecard: Scorecard }) {
  if (scorecard.innings.length === 0) return <p className="empty">The scorecard appears after the first ball.</p>;

  return (
    <>
      {[...scorecard.innings].reverse().map((innings) => (
        <section key={innings.innings} className="card">
          <h2>
            {innings.battingTeam} {innings.runs}/{innings.wickets} <small>({innings.overs})</small>
          </h2>
          <table>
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
              {innings.batters.map((b) => (
                <tr key={b.name}>
                  <th scope="row">
                    {b.name}
                    <small>{b.dismissal}</small>
                  </th>
                  <td>{b.runs}</td>
                  <td>{b.balls}</td>
                  <td>{b.fours}</td>
                  <td>{b.sixes}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Extras: {innings.extras}</p>
          <table>
            <thead>
              <tr>
                <th scope="col">Bowler</th>
                <th scope="col">O</th>
                <th scope="col">R</th>
                <th scope="col">W</th>
              </tr>
            </thead>
            <tbody>
              {innings.bowlers.map((b) => (
                <tr key={b.name}>
                  <th scope="row">{b.name}</th>
                  <td>{formatOvers(b.balls)}</td>
                  <td>{b.runs}</td>
                  <td>{b.wickets}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
