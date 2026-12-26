// End of innings summary with three highlights. The facts are computed first; the model only words them.
import type { InningsCard, Summary } from '../../../shared/types.js';
import { numbersAreGrounded } from './grounding.js';
import type { Llm } from './llm.js';
import { formatOvers } from '../cricket/scorecard.js';

export function highlightsOf(card: InningsCard): string[] {
  const batter = [...card.batters].sort((a, b) => b.runs - a.runs)[0]!;
  const bowler = [...card.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0]!;
  const biggest = card.overRuns.indexOf(Math.max(...card.overRuns));
  return [
    `${batter.name} top-scored with ${batter.runs} off ${batter.balls} balls.`,
    `${bowler.name} was the pick of the bowlers: ${bowler.wickets}/${bowler.runs} from ${formatOvers(bowler.balls)} overs.`,
    `Over ${biggest + 1} was the biggest, with ${card.overRuns[biggest]} runs.`,
  ];
}

const SYSTEM = `You write short cricket innings summaries.
In at most 60 words, summarise the innings using only the facts given. Do not add any number, name or event.
Reply with the summary only.`;

export async function summarise(matchId: string, cycle: number, card: InningsCard, llm: Llm): Promise<Summary> {
  const highlights = highlightsOf(card);
  const headline = `${card.battingTeam} finished on ${card.runs}/${card.wickets} from ${card.overs} overs.`;
  const facts = { headline, highlights };
  const reply = await llm({ system: SYSTEM, user: JSON.stringify(facts), priority: 'high', timeoutMs: 8000 });
  const text = reply && reply.length <= 600 && numbersAreGrounded(reply, facts) ? reply : headline;
  return { type: 'summary', matchId, cycle, innings: card.innings, text, highlights };
}
