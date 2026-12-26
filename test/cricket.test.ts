import { describe, expect, it } from 'vitest';
import { applyDelivery, bucketOf, emptyScorecard, formatOvers, runRate } from '../server/src/cricket/scorecard.js';
import { VARIANTS, generateMatch } from '../server/src/cricket/simulator.js';
import type { Delivery } from '../shared/types.js';

const delivery = (changes: Partial<Delivery> = {}): Delivery => ({
  innings: 1,
  over: 1,
  ball: 1,
  battingTeam: 'A',
  bowlingTeam: 'B',
  batter: 'Striker',
  nonStriker: 'Partner',
  bowler: 'Bowler',
  batterRuns: 0,
  extraRuns: 0,
  extraType: null,
  legal: true,
  wicket: null,
  ...changes,
});

describe('scorecard rules', () => {
  it('counts wides and no-balls as runs but not as balls of the over', () => {
    const card = emptyScorecard(1, 20);
    applyDelivery(card, delivery({ legal: false, extraType: 'wide', extraRuns: 1 }));
    applyDelivery(card, delivery({ legal: false, extraType: 'noball', extraRuns: 1, batterRuns: 4 }));
    const innings = applyDelivery(card, delivery({ batterRuns: 2 }));

    expect(innings.runs).toBe(8);
    expect(innings.overs).toBe('0.1');
    expect(innings.batters[0]).toMatchObject({ runs: 6, balls: 2 });
  });

  it('does not charge leg byes to the bowler', () => {
    const card = emptyScorecard(1, 20);
    const innings = applyDelivery(card, delivery({ extraType: 'legbye', extraRuns: 1 }));
    expect(innings.bowlers[0]).toMatchObject({ runs: 0, balls: 1 });
    expect(innings.runs).toBe(1);
  });

  it('gives run outs to nobody and other wickets to the bowler', () => {
    const card = emptyScorecard(1, 20);
    applyDelivery(card, delivery({ wicket: { kind: 'run out', player: 'Striker' } }));
    const innings = applyDelivery(card, delivery({ batter: 'Next', wicket: { kind: 'bowled', player: 'Next' } }));
    expect(innings.wickets).toBe(2);
    expect(innings.bowlers[0]!.wickets).toBe(1);
  });

  it('formats overs and run rate from legal balls only', () => {
    expect(formatOvers(22)).toBe('3.4');
    expect(runRate(33, 22)).toBe(9);
    expect(runRate(0, 0)).toBe(0);
  });

  it('puts run totals into the right bucket', () => {
    expect([0, 5, 6, 10, 11, 36].map(bucketOf)).toEqual(['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
  });
});

describe('simulator', () => {
  it('is deterministic', () => {
    expect(generateMatch(2, 20)).toEqual(generateMatch(2, 20));
  });

  it('always produces a finished match that follows the rules', () => {
    for (let variant = 0; variant < VARIANTS; variant += 1) {
      const card = emptyScorecard(1, 20);
      for (const next of generateMatch(variant, 20)) applyDelivery(card, next);

      expect(card.result).not.toBeNull();
      expect(card.innings).toHaveLength(2);
      for (const innings of card.innings) {
        expect(innings.legalBalls).toBeLessThanOrEqual(120);
        expect(innings.wickets).toBeLessThanOrEqual(10);
        const fromOvers = innings.overRuns.reduce((a, b) => a + b, 0);
        const fromBatters = innings.batters.reduce((a, b) => a + b.runs, 0) + innings.extras;
        expect(fromOvers).toBe(innings.runs);
        expect(fromBatters).toBe(innings.runs);
      }
    }
  });
});
