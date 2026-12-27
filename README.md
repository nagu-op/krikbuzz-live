# Krikbuzz Live

A real-time cricket match centre: live score, ball-by-ball commentary, over predictions, fan chat and
"Ask the match". A built-in simulator plays an endless demo match (id `demo`). All teams and players are fictional.

**Live link:** https://krikbuzz-live-w0v2.onrender.com/

Diagram, data model and trade-offs: [ARCHITECTURE.md](ARCHITECTURE.md)

## Test logins

These are public demo accounts for reviewers.

| Role | Email | Password |
|---|---|---|
| Fan | _add after deploying_ | _add after deploying_ |
| Admin | _add after deploying_ | _add after deploying_ |

## Feature status

| Requirement | Status |
|---|---|
| M1 Auth and roles | Done |
| M2 Live feed and scorecard | Done |
| M3 Realtime fan-out and replay | Done; 50 clients on the live link all got every ball, at most 12 ms apart |
| M4 Predictions and leaderboard | Done |
| M5 Chat, rate limit, moderation | Done; word list plus AI when a key is set |
| M6 AI commentary and Ask | Done; templates and rules when the AI is unavailable |
| M7 Mobile UI, states, accessibility | Done |
| G1 Two instances with Redis | Not built |
| G2 Innings summary with 3 highlights | Done |
| Bonus: offline scorecard (PWA) | Done |
| Bonus: voice "Ask the match" | Built; needs a browser with speech recognition |
| Bonus: push notifications | Not built |
| Extra: light and dark themes | Done; light by default |

## Setup

Needs Node 22 or newer. No database server or API key is needed locally.

```bash
npm install
npm run build
npm start          # http://localhost:3000
```

To change settings, copy [`.env.example`](.env.example) to `.env`. For development, run `npm run dev`
and `npm run dev:web` in two terminals.

```bash
npm test           # contract, rules, engine and AI guardrail tests
npm run typecheck
npm run loadtest -- http://localhost:3000 50 30
```

## Deploying

The live app runs the `Dockerfile` on Render (free web service, Singapore), with Supabase Postgres,
Google Gemini and a cron-job.org check every 10 minutes to keep it awake.

To deploy your own copy, build the `Dockerfile` on a host that runs a long-lived process with WebSockets, attach a Postgres
database, and set the variables in `.env.example`. The host must not put the service to sleep; on a
free plan that does, have an uptime monitor call `/api/health` every 10 minutes.

## API

| Method and path | Auth | Notes |
|---|---|---|
| `GET /api/health` | | `{ "status": "ok" }` |
| `POST /api/auth/signup` `{email,password,name}` | | `{ token, user }`. Always role `fan` |
| `POST /api/auth/login` `{email,password}` | | `{ token, user }` |
| `GET /api/matches`, `GET /api/matches/:id` | | List, and a full snapshot |
| `GET /api/matches/:id/balls?since=<seq>` | | `{ balls }`: every retained ball after `seq` |
| `WS /ws?matchId=<id>&since=<seq>` | | Replay, then live. Without `since`, live only |
| `POST /api/matches/:id/predictions` `{innings,over,bucket}` | Bearer | 409 if locked or already predicted |
| `GET /api/matches/:id/predictions/me` | Bearer | Your last 20 |
| `GET /api/matches/:id/leaderboard` | | |
| `GET /api/matches/:id/chat` | | Last 50 messages |
| `POST /api/matches/:id/chat` `{text}` | Bearer | 429 over 5 per 10 s, 422 if abusive |
| `POST /api/matches/:id/ask` `{question}` | Bearer | `{ answer, answered }` |
| `GET /api/matches/:id/summaries` | | Innings summaries with 3 highlights |
| `POST /api/matches/:id/simulate` `{balls?}` | Admin | Bowls 1 to 6 balls immediately |

Every ball is a message with `type: "ball"` and a `seq` that only increases, even when the match restarts.
`over` is 1-based. The socket also sends `commentary`, `chat`, `over` and `summary` messages, which do not use `seq`.

## AI usage log

**Building the project**

| Date | Tool | Used for |
|---|---|---|
| 26 Dec | Claude Code (Claude Sonnet) | Planning from the problem statement, writing the code, tests and documentation, and checking the app locally |
| 26–27 Dec | Claude Code (Claude Sonnet) | Deployment guidance, testing the live link, redesigning the interface, the theme switch and bug fixes |

**Inside the product** (an OpenAI-compatible model, set by environment variables)

| Feature | What the model does | Guardrail |
|---|---|---|
| Commentary | Writes lines from one ball's data each | Rejected if it has unknown numbers, events or players |
| Ask the match | Only when the rules do not understand: picks a query and player name | Code computes the answer; anything else is refused |
| Chat moderation | Answers ALLOW or BLOCK | A word list runs first and works without the model |
| Innings summary | Writes the summary text | Checked against the scorecard numbers, with a template fallback |
