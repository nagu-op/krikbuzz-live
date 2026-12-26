import { describe, expect, it } from 'vitest';
import { openDb } from '../server/src/db.js';
import { MatchEngine } from '../server/src/match/engine.js';

const events = { ball() {}, async overEnd() {}, async inningsEnd() {} };
const options = { overs: 20, intervalMs: 2500, retainCycles: 3 };

describe('match engine', () => {
  it('resumes after a restart and recovers when another copy wrote first', async () => {
    const db = await openDb(null, 'memory://');
    const first = new MatchEngine(db, options, events);
    await first.load();
    for (let i = 0; i < 8; i += 1) await first.bowl();

    // A restart carries on with the same score and the next seq.
    const second = new MatchEngine(db, options, events);
    await second.load();
    expect(second.card).toEqual(first.card);
    expect((await second.bowl()).seq).toBe(9);

    // `first` is now behind: one attempt fails, then it catches up.
    await expect(first.bowl()).rejects.toThrow();
    expect((await first.bowl()).seq).toBe(10);
    await db.close();
  }, 60_000);
});
