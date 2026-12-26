// Types used by both the server and the web app.
// Only types live here, so nothing from this file exists at runtime.

export type Role = 'fan' | 'admin';

export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
}

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'run out' | 'stumped';
export type Bucket = '0-5' | '6-10' | '11+';
export type InningsNo = 1 | 2;

/** What happened on one delivery, without any running totals. */
export interface Delivery {
  innings: InningsNo;
  /** 1-based over number. */
  over: number;
  /** Legal ball number inside the over (1-6). A wide shares the number of the ball that follows it. */
  ball: number;
  battingTeam: string;
  bowlingTeam: string;
  batter: string;
  nonStriker: string;
  bowler: string;
  batterRuns: number;
  extraRuns: number;
  extraType: ExtraType | null;
  /** Wides and no-balls are not legal and do not count towards the over. */
  legal: boolean;
  wicket: { kind: WicketKind; player: string } | null;
}

export interface ScoreLine {
  runs: number;
  wickets: number;
  /** "3.4" means 3 completed overs and 4 legal balls. */
  overs: string;
  runRate: number;
  target: number | null;
}

export interface Ball extends Delivery {
  type: 'ball';
  matchId: string;
  /** Strictly increasing for the whole life of the match. It never resets. */
  seq: number;
  /** Which replay of the looping demo match this ball belongs to. */
  cycle: number;
  /** Position of this delivery inside the cycle. */
  index: number;
  runs: number;
  ts: number;
  score: ScoreLine;
  commentary: string | null;
}

export interface BatterLine {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  dismissal: string;
}

export interface BowlerLine {
  name: string;
  balls: number;
  runs: number;
  wickets: number;
}

export interface InningsCard {
  innings: InningsNo;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: number;
  batters: BatterLine[];
  bowlers: BowlerLine[];
  /** Runs scored in each over, index 0 is over 1. */
  overRuns: number[];
  fallOfWickets: { player: string; runs: number; overs: string }[];
  complete: boolean;
}

export interface Scorecard {
  cycle: number;
  oversPerInnings: number;
  innings: InningsCard[];
  target: number | null;
  result: string | null;
}

export interface PredictionTarget {
  cycle: number;
  innings: InningsNo;
  over: number;
}

export interface Prediction extends PredictionTarget {
  bucket: Bucket;
  /** null until the over has been bowled. */
  points: number | null;
}

export interface LeaderboardRow {
  rank: number;
  userId: number;
  name: string;
  points: number;
  predictions: number;
  exact: number;
}

export interface ChatMessage {
  type: 'chat';
  matchId: string;
  id: number;
  userId: number;
  name: string;
  text: string;
  ts: number;
}

export interface Summary {
  type: 'summary';
  matchId: string;
  cycle: number;
  innings: InningsNo;
  text: string;
  highlights: string[];
}

export type ServerMessage =
  | Ball
  | ChatMessage
  | Summary
  | { type: 'commentary'; matchId: string; ballSeq: number; text: string }
  | { type: 'over'; matchId: string; cycle: number; innings: InningsNo; over: number; runs: number; bucket: Bucket };

export interface Snapshot {
  match: MatchInfo;
  scorecard: Scorecard;
  recentBalls: Ball[];
  lastSeq: number;
  predictionTarget: PredictionTarget;
}

export interface MatchInfo {
  id: string;
  title: string;
  teams: [string, string];
  status: 'live';
  cycle: number;
  innings: InningsNo;
  score: ScoreLine;
}
