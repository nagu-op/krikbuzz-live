# Walkthrough notes

Read this with the code open. For each answer, open the file and find the lines yourself.
Say it in your own words; do not memorise.

## The one-minute story
"One Node server does everything. A simulator bowls a ball every 2.5 seconds. The server saves it,
then pushes it to every connected phone over a WebSocket. Phones that drop out send the number of the
last ball they saw and get everything after it. Fans predict the next over and chat. The AI writes
commentary and understands questions, but it is never trusted with numbers."

## Follow one ball
1. `server/src/match/engine.ts`, `bowlNext()`: take the next delivery, work out the new score.
2. Insert into the `balls` table.
3. Add to the in-memory log and publish. No `await` between these.
4. `server/src/realtime/hub.ts`, `publish()`: make the JSON once, send it to every socket.
5. `web/src/useLiveMatch.ts`, `receive()`: check the number, update the screen.
6. Meanwhile `server/src/ai/commentary.ts` picks the line for this ball and sends it as a second message.

## The three questions they told us about

### How does a reconnecting fan get missed balls?
- Every ball has a `seq`: 1, 2, 3… and it never resets.
- The phone remembers the last one and connects with `?since=<that number>`.
- `hub.join()` sends everything after it, then subscribes. Because JavaScript runs one thing at a time
  and there is no `await` in that function, no ball can arrive between the two steps.
- If the phone ever sees a jump in numbers, it reloads a fresh snapshot.
- Retry waits double each time with some randomness, so phones do not all return together.

### How do you stop the AI from inventing stats?
- For questions: rules understand common wording. Otherwise the LLM returns only a label such as
  `top_scorer` and a player name. `server/src/ai/ask.ts` computes the answer from the scorecard.
- Unknown label, unknown player or a name we do not know: refuse.
- For commentary: the model sees only that one ball. If its line has a number that is not in the data,
  or claims a six, four or wicket that did not happen, it is thrown away and a template is used.
- Honest limit: these checks catch numbers and main events, not every possible wrong adjective.

### What breaks first at 100,000 fans?
- **Chat.** If 1% of fans send one message every 10 seconds, that is 100 messages a second,
  times 100,000 receivers: 10 million sends a second.
- **Then the ball fan-out.** A ball is about 470 bytes, so one ball to 100,000 phones is about 47 MB,
  roughly 380 Mbit/s if it must arrive within a second. One Node process cannot do that.
- **Then reconnect storms** after a network blip.
- Fixes: several hub servers fed by Redis pub/sub; only one of them runs the simulator; batch chat
  messages and show each fan a sample; keep limits and recent balls in Redis. **None of this is built.**

## Other likely questions

**How can a free AI plan comment on a ball every few seconds?** It cannot, one request at a time:
that is over 30,000 balls a day against a limit of a few hundred requests or fewer. The demo repeats
five matches, so `server/src/ai/writer.ts` writes lines in batches of 15, checks each one, and
stores it. A ball with no stored line yet gets a template. The rest of the quota is left for chat
moderation and questions.

**What can go wrong with batching?** The model can mix up balls. A reply with the wrong number of
lines is dropped, and a line naming a player who is not part of that ball is rejected.

**How are passwords stored?** scrypt with a random salt per user (`auth.ts`). Never the password itself.

**How are roles enforced?** The role is inside a signed token. The server verifies the signature and
checks the role on the simulate endpoint. Signup ignores any `role` sent by the client.

**How do you stop double predictions?** A unique constraint on (match, cycle, innings, over, user).
Even two requests at the same instant cannot both insert.

**When does an over lock?** When its first ball is bowled. The server decides, never the phone.

**What is a "cycle"?** The demo match repeats forever. Each replay has its own cycle number, so you can
predict over 3 again in the next match, while `seq` keeps counting up.

**Why is over 3.4 not 3.4 in decimal?** It means 3 overs and 4 legal balls, 22 balls. Wides and
no-balls add runs but do not count. Run rate is runs × 6 ÷ legal balls.

**What if the server restarts?** It reloads the balls, rebuilds the score and continues the same match.

**What if the AI is down?** The match carries on. Templates replace commentary and the word list
moderates chat.

**Why one service instead of separate ones?** Less to deploy and fail for one match. The parts are in
separate folders, so they can be split later.

**What would you do next?** Redis for several instances, cookie-based sessions, push notifications.

## Words to be comfortable with
- **WebSocket:** a connection that stays open, so the server can push without being asked.
- **Fan-out:** sending one message to many receivers.
- **Idempotent:** safe to run twice. Over scoring only touches unscored rows.
- **Backpressure:** what to do when a receiver is too slow. We disconnect it and it catches up.
- **Service worker:** a script in the browser that can serve the app with no network.

## Practise
Explain aloud, without notes: the story, one ball's journey, and the three questions. Then change
one small thing yourself, for example the points for a correct prediction, and run `npm test`.
