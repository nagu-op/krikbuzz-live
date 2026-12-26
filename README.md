# Krikbuzz Live

A real-time cricket match centre: live score, ball-by-ball commentary, over predictions, fan chat and
"Ask the match". A built-in simulator plays an endless demo match (id `demo`). All teams and players are fictional.

## Run it

Needs Node 22 or newer. No database server or API key is needed locally.

```bash
npm install
npm run build
npm start          # http://localhost:3000
```

For development, run `npm run dev` and `npm run dev:web` in two terminals.

```bash
npm test           # contract, rules, engine and AI guardrail tests
npm run typecheck
npm run loadtest -- http://localhost:3000 50 30
```

## How it fits together

```mermaid
flowchart LR
  S[Simulator] --> E[Match engine]
  E -->|1. store| DB[(Postgres)]
  E -->|2. broadcast| H[WebSocket hub]
  H --> F[Fans]
  E -.->|3. in background| AI[AI commentary]
  AI -.-> H
  F -->|REST| API[Auth, predictions, chat, ask]
  API --> DB
  API -.-> LLM[LLM: moderation, question parsing]
```

One Node process serves the web app, the REST API and the WebSocket on one URL.

| Folder | What is in it |
|---|---|
| `server/src/cricket` | Scoring rules (pure functions) and the simulator |
| `server/src/match` | The engine that bowls, stores and announces balls |
| `server/src/realtime` | WebSocket fan-out and replay |
| `server/src/ai` | LLM client, commentary, Ask, summaries, guardrails |
| `server/src/chat` | Chat routes and moderation |
| `web/src` | React app (mobile first, installable, works offline for the scorecard) |
| `test` | Automated tests |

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

## Design decisions

- **Store, then broadcast.** A fan never sees a ball that could be lost.
- **No gap on reconnect.** Replay and subscribe happen in one synchronous step.
- **The server decides locks.** An over is locked once its first ball has been bowled. A database
  unique constraint enforces one prediction per fan per over.
- **The model never supplies numbers.** For questions it only picks a query; code computes the answer.
  Generated commentary and summaries are rejected if they contain unsupported numbers or events.
- **AI is optional.** If the LLM is slow, down or out of quota, templates and the word list take over.

## Deploying

Build the `Dockerfile` on any host that keeps a long-running process with WebSockets, attach a Postgres
database, and set the variables in `.env.example`. The host must not put the service to sleep.

## Known limits

- One server instance. The hub, rate limits and simulator live in memory, so scaling out needs a shared
  channel such as Redis pub/sub. That is not built.
- Balls older than `RETAIN_CYCLES` replays are deleted to fit a small database.
- Sign-in tokens are kept in `localStorage`, which a cross-site script could read. React escapes all
  text shown here; cookies with CSRF protection would be the next step.
