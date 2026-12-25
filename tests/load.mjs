import {
  assertLocalTestOptIn,
  closeAll,
  createTeam,
  hostSocket,
  participantSocket,
  roomId,
} from './helpers.mjs';

assertLocalTestOptIn();
if (process.env.BUZZER_RUN_LOCAL_LOAD !== 'true') {
  throw new Error('Refusing load run without BUZZER_RUN_LOCAL_LOAD=true.');
}
const teamCount = Number(process.env.BUZZER_LOAD_TEAMS ?? 8);
if (!Number.isInteger(teamCount) || teamCount < 2 || teamCount > 250) {
  throw new Error('BUZZER_LOAD_TEAMS must be an integer from 2 to 250.');
}
const batch = async (items, size, fn) => {
  for (let start = 0; start < items.length; start += size) {
    await Promise.all(items.slice(start, start + size).map((item, index) => fn(item, start + index)));
  }
};

const room = roomId('load');
const sockets = [];
try {
  const names = Array.from({ length: teamCount }, (_, i) => `Load Team ${String(i + 1).padStart(3, '0')}`);
  const teams = new Array(teamCount);
  await batch(names, 25, async (name, index) => { teams[index] = await createTeam(room, name); });
  const host = hostSocket(room);
  sockets.push(host);
  await host.opened;
  await host.next((message) => message.type === 'registration_bootstrap');
  const clients = new Array(teamCount);
  await batch(teams, 25, async (team, index) => {
    const socket = participantSocket(room, team.cookie);
    sockets.push(socket);
    await socket.opened;
    await socket.next((message) => message.type === 'registration_bootstrap');
    clients[index] = socket;
  });

  const prepared = await fetch(new URL(`/api/host/rooms/${room}/prepare`, process.env.BUZZER_TEST_BASE_URL ?? 'http://localhost:8787'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const preparedBody = await prepared.json();
  if (!prepared.ok) throw new Error(`Round prepare failed: ${JSON.stringify(preparedBody)}`);
  host.send({ type: 'enable_buzzer', round_id: preparedBody.round_id });
  const enabled = await Promise.all(clients.map((socket) => socket.next((message) => message.type === 'buzzer_enabled')));
  const round = enabled[0].round_id;
  const submittedAt = [];
  for (let i = 0; i < teamCount; i++) {
    submittedAt.push(performance.now());
    clients[i].send({ type: 'buzz', round_id: round, challenge: enabled[i].challenge });
  }
  const acknowledgements = await Promise.all(clients.map((socket) => socket.next((message) => message.type === 'buzz_accepted')));
  const latencies = acknowledgements.map((message, i) => message._receivedAtMs - submittedAt[i]).sort((a, b) => a - b);
  const reveal = await host.next((message) => message.type === 'draw_reveal', 15000);
  const acknowledgedIds = acknowledgements.map((message) => message.receipt_id).sort();
  const proofIds = reveal.receipts.map((receipt) => receipt.receipt_id).sort();
  const receiptSetMatchesProof = JSON.stringify(acknowledgedIds) === JSON.stringify(proofIds);
  const p = (q) => latencies[Math.min(latencies.length - 1, Math.ceil(q * latencies.length) - 1)];
  console.log(JSON.stringify({
    target: 'localhost',
    room,
    concurrentTeams: teamCount,
    acceptedReceipts: acknowledgements.length,
    revealedReceipts: reveal.receipts.length,
    acceptedPercent: +(acknowledgements.length * 100 / teamCount).toFixed(1),
    revealedPercent: +(reveal.receipts.length * 100 / teamCount).toFixed(1),
    uniqueReceipts: new Set(acknowledgements.map((message) => message.receipt_id)).size,
    receiptSetMatchesProof,
    ackLatencyMs: { min: +latencies[0].toFixed(2), p50: +p(0.5).toFixed(2), p95: +p(0.95).toFixed(2), max: +latencies.at(-1).toFixed(2) },
    outcome: reveal.receipts.length === teamCount && receiptSetMatchesProof && new Set(acknowledgements.map((message) => message.receipt_id)).size === teamCount ? 'all accepted' : 'saturation or correctness failure',
  }, null, 2));
  if (reveal.receipts.length !== teamCount || acknowledgements.length !== teamCount || !receiptSetMatchesProof) process.exitCode = 1;
} finally {
  await closeAll(sockets);
}
