// Generates the demo match. The same variant always produces the same match, which lets the
// server resume after a restart and reuse AI commentary when a match comes round again.
import type { Delivery, InningsNo, WicketKind } from '../../../shared/types.js';

// All teams and players are fictional.
export const TEAMS = [
  {
    name: 'Mumbai Monsoon',
    players: [
      'Arjun Mehra', 'Kabir Sethi', 'Rohan Iyer', 'Dev Malhotra', 'Nikhil Rao', 'Sameer Khan',
      'Aditya Nair', 'Farhan Ali', 'Vikram Joshi', 'Harsh Patil', 'Manav Desai',
    ],
  },
  {
    name: 'Chennai Cyclones',
    players: [
      'Karthik Subbu', 'Ishaan Verma', 'Pranav Menon', 'Tarun Bhat', 'Siddharth Das', 'Omar Qureshi',
      'Rahul Pillai', 'Anil Reddy', 'Yash Chauhan', 'Naveen Shetty', 'Joel Thomas',
    ],
  },
] as const;

/** How many different matches exist before they repeat. */
export const VARIANTS = 5;

/** A small seeded random number generator (mulberry32). Same seed, same numbers. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Outcome = 'dot' | 'one' | 'two' | 'three' | 'four' | 'six' | 'wicket' | 'wide' | 'noball' | 'legbye';

// Chances out of 100.
const OUTCOMES: [Outcome, number][] = [
  ['dot', 30], ['one', 33], ['two', 8], ['three', 1], ['four', 12],
  ['six', 6], ['wicket', 4], ['wide', 3], ['noball', 1], ['legbye', 2],
];

const RUNS: Partial<Record<Outcome, number>> = { one: 1, two: 2, three: 3, four: 4, six: 6 };

const WICKETS: [WicketKind, number][] = [
  ['caught', 55], ['bowled', 20], ['lbw', 15], ['run out', 7], ['stumped', 3],
];

function pick<T>(table: [T, number][], roll: number): T {
  let remaining = roll * table.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [value, weight] of table) {
    remaining -= weight;
    if (remaining < 0) return value;
  }
  return table[0]![0];
}

export function generateMatch(variant: number, overs: number): Delivery[] {
  const rng = random(1000 + variant);
  const deliveries: Delivery[] = [];
  // Teams take turns to bat first.
  const order = variant % 2 === 0 ? [0, 1] : [1, 0];
  let target: number | null = null;

  for (const innings of [1, 2] as InningsNo[]) {
    const batting = TEAMS[order[innings - 1]!]!;
    const bowling = TEAMS[order[2 - innings]!]!;
    const attack = bowling.players.slice(-5);
    let striker = 0;
    let nonStriker = 1;
    let next = 2;
    let runs = 0;
    let wickets = 0;

    const finished = () => wickets >= 10 || (target !== null && runs >= target);

    for (let over = 1; over <= overs && !finished(); over += 1) {
      const bowlerName = attack[(over - 1) % attack.length]!;
      let legal = 0;
      while (legal < 6 && !finished()) {
        const outcome = pick(OUTCOMES, rng());
        const isLegal = outcome !== 'wide' && outcome !== 'noball';
        const delivery: Delivery = {
          innings,
          over,
          ball: legal + 1,
          battingTeam: batting.name,
          bowlingTeam: bowling.name,
          batter: batting.players[striker]!,
          nonStriker: batting.players[nonStriker]!,
          bowler: bowlerName,
          batterRuns: RUNS[outcome] ?? 0,
          extraRuns: outcome === 'wide' || outcome === 'noball' || outcome === 'legbye' ? 1 : 0,
          extraType: outcome === 'wide' || outcome === 'noball' || outcome === 'legbye' ? outcome : null,
          legal: isLegal,
          wicket: null,
        };
        if (outcome === 'wicket') {
          const kind = pick(WICKETS, rng());
          delivery.wicket = { kind, player: delivery.batter };
        }
        deliveries.push(delivery);

        runs += delivery.batterRuns + delivery.extraRuns;
        if (isLegal) legal += 1;

        if (delivery.wicket) {
          wickets += 1;
          if (next < batting.players.length) striker = next++;
        } else if ((delivery.batterRuns + (outcome === 'legbye' ? 1 : 0)) % 2 === 1) {
          [striker, nonStriker] = [nonStriker, striker];
        }
      }
      // Batters change ends after each over.
      [striker, nonStriker] = [nonStriker, striker];
    }
    if (innings === 1) target = runs + 1;
  }
  return deliveries;
}
