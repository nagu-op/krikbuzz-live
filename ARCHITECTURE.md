# Architecture

## Diagram

```mermaid
flowchart LR
  S[Simulator] --> E[Match engine]
  E -->|1. store| DB[(Postgres)]
  E -->|2. broadcast| H[WebSocket hub]
  H --> F[Fans]
  F -->|REST| API[Auth, predictions, chat, ask]
  API --> DB
  API -.->|moderation, question parsing| LLM[LLM]
  W[Commentary writer] -.->|batches of 15 balls| LLM
  W -->|checked lines| DB
  E -.->|3. look up line| DB
```

One Node process (Fastify and `ws`) serves the web app (React), the REST API and the WebSocket on one
URL.

| Folder | What is in it |
|---|---|
| `server/src/cricket` | Scoring rules (pure functions) and the simulator |
| `server/src/match` | The engine that bowls, stores and announces balls |
| `server/src/realtime` | WebSocket fan-out and replay |
| `server/src/ai` | LLM client, commentary, Ask, summaries, guardrails |
| `server/src/chat` | Chat routes and moderation |
| `shared` | Types used by both server and web |
| `web/src` | React app (mobile first, installable, works offline for the scorecard) |
| `test` | Automated tests |

## Data model

The tables are created at startup (`server/src/db.ts`).

| Table | Key columns | Rules |
|---|---|---|
| `users` | id, email, name, password_hash, role | email unique; role is `fan` or `admin` |
| `balls` | match_id, seq, cycle, data (JSON) | primary key (match_id, seq) |
| `predictions` | match_id, cycle, innings, over_no, user_id, bucket, points | unique per fan per over; points empty until scored |
| `chat_messages` | id, match_id, user_id, name, text | only messages that passed moderation |
| `commentary_cache` | key (match variant, overs, ball position), text | one AI line per ball of each repeating match |
| `summaries` | match_id, cycle, innings, data (JSON) | one per innings |

The scorecard is not stored. It is rebuilt from the balls, so it cannot disagree with them.

## A ball, end to end

1. The engine takes the next delivery and works out the new score.
2. It inserts the ball into `balls`.
3. It adds the ball to the in-memory log and publishes it to every socket.
4. It looks up the commentary line and sends it as a second message.

A fan who reconnects sends `?since=<seq>` and receives everything after it, then live balls.

## Design decisions and trade-offs

| Decision | Why | Cost |
|---|---|---|
| Store, then broadcast | A fan never sees a ball that could be lost | A slow database delays the ball |
| Replay and subscribe in one synchronous step | No gap and no duplicate on reconnect | Depends on a single process |
| Recent balls kept in memory | Replays do not hit the database | Memory grows with retained matches |
| The server decides when an over locks | A phone's clock cannot be trusted | A very late tap is refused |
| The model never supplies numbers | It only picks a query; code computes the answer | Unusual wording may be refused |
| Commentary written in batches ahead of time | Fits a free AI quota and never slows the feed | A new deployment shows templates until lines are written |
| Old replays deleted after `RETAIN_CYCLES` | Fits a small free database | Very old balls cannot be replayed |
| Token in `localStorage` | Simple, and no cross-site request forgery | A cross-site script could read it |
| `sslmode=no-verify` for the hosted database | The provider uses its own certificate authority | Traffic is encrypted but the server certificate is not checked |

## Scaling limits

There is one server instance: the hub, rate limits and simulator live in memory. To scale out, several
hub servers would receive balls through Redis pub/sub, with only one running the simulator. That is
not built. At 100,000 fans, chat fan-out is the first thing to break, then ball fan-out bandwidth.
