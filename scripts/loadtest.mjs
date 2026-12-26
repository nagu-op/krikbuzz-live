// Connects many fans to a running server and checks that every ball reaches every one of them,
// then that a reconnecting fan gets exactly what they missed.
// Usage: node scripts/loadtest.mjs [url] [clients] [seconds]
import { WebSocket } from 'ws';

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const count = Number(process.argv[3] ?? 50);
const seconds = Number(process.argv[4] ?? 30);
const socketUrl = `${base.replace(/^http/, 'ws')}/ws?matchId=demo`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** seq -> the moment each client received it */
const arrivals = new Map();

function connect(query = '') {
  const socket = new WebSocket(socketUrl + query);
  const seqs = [];
  socket.on('message', (data) => {
    const message = JSON.parse(data.toString());
    if (message.type !== 'ball') return;
    seqs.push(message.seq);
    if (!query) (arrivals.get(message.seq) ?? arrivals.set(message.seq, []).get(message.seq)).push(performance.now());
  });
  const opened = new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  return { socket, seqs, opened };
}

const fans = Array.from({ length: count }, () => connect());
await Promise.all(fans.map((fan) => fan.opened));
console.log(`${count} clients connected to ${base}. Listening for ${seconds}s…`);
await sleep(seconds * 1000);

// Compare only the balls that fall inside every client's listening window.
const first = Math.max(...fans.map((f) => f.seqs[0] ?? Infinity));
const last = Math.min(...fans.map((f) => f.seqs.at(-1) ?? -Infinity));
const balls = last - first + 1;
const complete = balls > 0 && fans.every((f) => {
  const inWindow = f.seqs.filter((s) => s >= first && s <= last);
  return inWindow.length === balls && inWindow.every((s, i) => s === first + i);
});
const spreads = [];
for (let seq = first; seq <= last; seq += 1) {
  const times = arrivals.get(seq) ?? [];
  spreads.push(Math.max(...times) - Math.min(...times));
}

// Drop one fan, let some balls go by, then reconnect with `since`.
const [dropped] = fans;
dropped.socket.close();
await sleep(500);
const lastSeen = dropped.seqs.at(-1);
await sleep(8000);
const back = connect(`&since=${lastSeen}`);
await back.opened;
await sleep(4000);
const replayed = back.seqs.length > 0 && back.seqs.every((s, i) => s === lastSeen + 1 + i);

console.log(`Balls compared:            ${balls}`);
console.log(`Every client got them all: ${complete ? 'yes' : 'NO'}`);
console.log(`Slowest fan behind fastest: ${Math.max(...spreads).toFixed(0)} ms (worst ball)`);
console.log(`Reconnect replay:          ${replayed ? `ok, ${back.seqs.length} balls from seq ${lastSeen + 1}, no gaps` : 'FAILED'}`);

for (const fan of [...fans, back]) fan.socket.close();
process.exit(complete && replayed && Math.max(...spreads) < 1000 ? 0 : 1);
